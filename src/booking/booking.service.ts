import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { PaymentService } from '../payment/payment.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { v4 as uuidv4 } from 'uuid';
import { Prisma } from '@prisma/client';

@Injectable()
export class BookingService {
  private readonly logger = new Logger(BookingService.name);

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    private paymentService: PaymentService,
  ) {}

  async createBooking(dto: CreateBookingDto) {
    // Check idempotency
    if (dto.idempotency_key) {
      const existing = await this.prisma.idempotencyKey.findUnique({
        where: { key: dto.idempotency_key },
      });
      if (existing && existing.status === 'completed') {
        return existing.response;
      }
      if (existing && existing.status === 'processing') {
        throw new ConflictException('Booking is already being processed');
      }
      await this.prisma.idempotencyKey.create({
        data: {
          key: dto.idempotency_key,
          status: 'processing',
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
    }

    // 1. Verify reservation exists and is valid
    const reservation = await this.redis.getReservation(dto.reservation_id);
    if (!reservation) {
      throw new NotFoundException('Reservation not found or expired');
    }

    // Verify the reservation belongs to this user
    if (reservation.userId !== dto.user_id) {
      throw new BadRequestException('Reservation does not belong to this user');
    }

    // Verify ticket IDs match
    const reservedTickets = reservation.ticketIds as string[];
    const requestedSet = new Set(dto.tickets);
    const reservedSet = new Set(reservedTickets);
    if (dto.tickets.length !== reservedTickets.length || !dto.tickets.every(t => reservedSet.has(t))) {
      throw new BadRequestException('Ticket IDs do not match the reservation');
    }

    try {
      // 2. Calculate total amount
      const tickets = await this.prisma.ticket.findMany({
        where: { id: { in: dto.tickets }, status: 'reserved', reservationId: dto.reservation_id },
      });

      if (tickets.length !== dto.tickets.length) {
        throw new ConflictException('Some tickets are no longer in reserved state');
      }

      const totalAmount = tickets.reduce((sum, t) => sum + Number(t.price), 0);

      // 3. Create payment intent with Stripe
      const paymentIntent = await this.paymentService.createPaymentIntent({
        amount: Math.round(totalAmount * 100), // Stripe uses cents
        currency: dto.payment_details.currency || 'brl',
        paymentMethodId: dto.payment_details.payment_method_id,
        metadata: {
          reservation_id: dto.reservation_id,
          user_id: dto.user_id,
          ticket_ids: dto.tickets.join(','),
        },
      });

      // 4. Finalize booking in a transaction
      const booking = await this.prisma.$transaction(async (tx) => {
        // Lock tickets and verify they're still reserved for this reservation
        const lockedTickets = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM tickets
          WHERE id = ANY(${dto.tickets}::uuid[])
            AND status = 'reserved'
            AND reservation_id = ${dto.reservation_id}::uuid
          FOR UPDATE
        `;

        if (lockedTickets.length !== dto.tickets.length) {
          throw new ConflictException('Tickets are no longer available for booking');
        }

        // Transition tickets to booked
        await tx.$executeRaw`
          UPDATE tickets
          SET status = 'booked',
              version = version + 1,
              updated_at = NOW()
          WHERE id = ANY(${dto.tickets}::uuid[])
            AND status = 'reserved'
            AND reservation_id = ${dto.reservation_id}::uuid
        `;

        // Create booking record
        const bookingId = uuidv4();
        const booking = await tx.booking.create({
          data: {
            id: bookingId,
            userId: dto.user_id,
            reservationId: dto.reservation_id,
            status: 'confirmed',
            totalAmount: totalAmount,
            paymentIntentId: paymentIntent.id,
            paymentStatus: 'succeeded',
            idempotencyKey: dto.idempotency_key,
            items: {
              create: tickets.map((t) => ({
                ticketId: t.id,
                price: t.price,
              })),
            },
          },
        });

        // Write outbox event for booking confirmation
        await tx.outbox.create({
          data: {
            aggregateType: 'booking',
            aggregateId: bookingId,
            eventType: 'booking.confirmed',
            payload: {
              bookingId,
              userId: dto.user_id,
              ticketIds: dto.tickets,
              totalAmount,
              paymentIntentId: paymentIntent.id,
            },
          },
        });

        return booking;
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        timeout: 15000,
      });

      // 5. Clean up Redis reservation
      await this.redis.deleteReservation(dto.reservation_id);

      const response = {
        booking_id: booking.id,
        tickets: dto.tickets,
        total_amount: totalAmount,
        status: booking.status,
        payment_status: booking.paymentStatus,
        payment_intent_id: paymentIntent.id,
      };

      // Update idempotency key
      if (dto.idempotency_key) {
        await this.prisma.idempotencyKey.update({
          where: { key: dto.idempotency_key },
          data: { status: 'completed', response: response as any },
        });
      }

      this.logger.log(`Booking confirmed: ${booking.id}`);
      return response;

    } catch (error) {
      if (dto.idempotency_key) {
        await this.prisma.idempotencyKey.deleteMany({
          where: { key: dto.idempotency_key, status: 'processing' },
        });
      }
      throw error;
    }
  }
}
