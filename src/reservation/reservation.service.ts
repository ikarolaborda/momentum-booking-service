import {
  Injectable,
  ConflictException,
  UnprocessableEntityException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { CreateReservationDto } from './dto/create-reservation.dto';
import { v4 as uuidv4 } from 'uuid';
import { Prisma } from '@prisma/client';

const RESERVATION_TTL_SECONDS = parseInt(process.env.RESERVATION_TTL_SECONDS || '420', 10);

@Injectable()
export class ReservationService {
  private readonly logger = new Logger(ReservationService.name);

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
  ) {}

  async createReservation(dto: CreateReservationDto) {
    // Check idempotency
    if (dto.idempotency_key) {
      const existing = await this.prisma.idempotencyKey.findUnique({
        where: { key: dto.idempotency_key },
      });
      if (existing && existing.status === 'completed') {
        return existing.response;
      }
      if (existing && existing.status === 'processing') {
        throw new ConflictException('Request is already being processed');
      }
      // Create idempotency record
      await this.prisma.idempotencyKey.create({
        data: {
          key: dto.idempotency_key,
          status: 'processing',
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
    }

    const reservationId = uuidv4();

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        // CRITICAL: Use SELECT FOR UPDATE SKIP LOCKED to acquire row-level locks
        // SKIP LOCKED ensures we don't block if another transaction holds the lock,
        // instead those rows are simply not returned (indicating they're being reserved)
        const lockedTickets = await tx.$queryRaw<Array<{ id: string; event_id: string; price: string }>>`
          SELECT id, event_id, price
          FROM tickets
          WHERE id = ANY(${dto.tickets}::uuid[])
            AND status = 'available'
          FOR UPDATE SKIP LOCKED
        `;

        // Verify we got all requested tickets
        if (lockedTickets.length !== dto.tickets.length) {
          const lockedIds = new Set(lockedTickets.map((t) => t.id));
          const unavailable = dto.tickets.filter((id) => !lockedIds.has(id));
          throw new ConflictException(
            `Tickets no longer available: ${unavailable.join(', ')}`,
          );
        }

        // Verify all tickets belong to the same event
        const eventIds = new Set(lockedTickets.map((t) => t.event_id));
        if (eventIds.size > 1) {
          throw new UnprocessableEntityException(
            'All tickets must belong to the same event',
          );
        }

        // Atomically transition tickets to reserved status
        const now = new Date();
        await tx.$executeRaw`
          UPDATE tickets
          SET status = 'reserved',
              reserved_at = ${now},
              reserved_by = ${dto.user_id}::uuid,
              reservation_id = ${reservationId}::uuid,
              version = version + 1,
              updated_at = ${now}
          WHERE id = ANY(${dto.tickets}::uuid[])
            AND status = 'available'
        `;

        // Write to outbox for event propagation
        await tx.outbox.create({
          data: {
            aggregateType: 'reservation',
            aggregateId: reservationId,
            eventType: 'reservation.created',
            payload: {
              reservationId,
              userId: dto.user_id,
              ticketIds: dto.tickets,
              eventId: lockedTickets[0].event_id,
            },
          },
        });

        return {
          eventId: lockedTickets[0].event_id,
          totalPrice: lockedTickets.reduce((sum, t) => sum + parseFloat(t.price), 0),
        };
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        timeout: 10000,
      });

      // Store reservation in Redis with TTL for automatic expiry
      const expiresAt = new Date(Date.now() + RESERVATION_TTL_SECONDS * 1000);
      await this.redis.setReservation(reservationId, {
        reservationId,
        userId: dto.user_id,
        ticketIds: dto.tickets,
        eventId: result.eventId,
        createdAt: new Date().toISOString(),
        expiresAt: expiresAt.toISOString(),
      }, RESERVATION_TTL_SECONDS);

      const response = {
        reservation_id: reservationId,
        tickets: dto.tickets,
        expires_at: expiresAt.toISOString(),
        ttl_seconds: RESERVATION_TTL_SECONDS,
        total_amount: result.totalPrice,
      };

      // Update idempotency key with response
      if (dto.idempotency_key) {
        await this.prisma.idempotencyKey.update({
          where: { key: dto.idempotency_key },
          data: { status: 'completed', response: response as any },
        });
      }

      this.logger.log(`Reservation created: ${reservationId} for ${dto.tickets.length} tickets`);
      return response;

    } catch (error) {
      // Clean up idempotency key on failure
      if (dto.idempotency_key) {
        await this.prisma.idempotencyKey.deleteMany({
          where: { key: dto.idempotency_key, status: 'processing' },
        });
      }
      throw error;
    }
  }

  async getReservation(reservationId: string) {
    return this.redis.getReservation(reservationId);
  }

  async releaseExpiredReservation(reservationId: string) {
    this.logger.log(`Releasing expired reservation: ${reservationId}`);

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.$executeRaw`
        UPDATE tickets
        SET status = 'available',
            reserved_at = NULL,
            reserved_by = NULL,
            reservation_id = NULL,
            version = version + 1,
            updated_at = NOW()
        WHERE reservation_id = ${reservationId}::uuid
          AND status = 'reserved'
      `;

      if (updated > 0) {
        await tx.outbox.create({
          data: {
            aggregateType: 'reservation',
            aggregateId: reservationId,
            eventType: 'reservation.expired',
            payload: { reservationId },
          },
        });
      }

      this.logger.log(`Released ${updated} tickets from reservation ${reservationId}`);
    });
  }
}
