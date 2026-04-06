import { Controller, Post, Req, Headers, Logger, RawBodyRequest, BadRequestException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiExcludeEndpoint } from '@nestjs/swagger';
import { FastifyRequest } from 'fastify';
import { PaymentService } from './payment.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReservationService } from '../reservation/reservation.service';

@ApiTags('Webhooks')
@Controller('webhooks')
export class WebhookController {
  private readonly logger = new Logger(WebhookController.name);

  constructor(
    private paymentService: PaymentService,
    private prisma: PrismaService,
    private reservationService: ReservationService,
  ) {}

  @Post('stripe')
  @ApiExcludeEndpoint()
  async handleStripeWebhook(
    @Req() req: RawBodyRequest<FastifyRequest>,
    @Headers('stripe-signature') signature: string,
  ) {
    if (!signature) {
      throw new BadRequestException('Missing stripe-signature header');
    }

    const rawBody = req.rawBody;
    if (!rawBody) {
      throw new BadRequestException('Missing request body');
    }

    const event = await this.paymentService.verifyWebhookSignature(rawBody, signature);
    if (!event) {
      throw new BadRequestException('Invalid webhook signature');
    }

    this.logger.log(`Stripe webhook: ${event.type}`);

    switch (event.type) {
      case 'payment_intent.succeeded':
        await this.handlePaymentSucceeded(event.data.object as any);
        break;
      case 'payment_intent.payment_failed':
        await this.handlePaymentFailed(event.data.object as any);
        break;
      default:
        this.logger.log(`Unhandled webhook event type: ${event.type}`);
    }

    return { received: true };
  }

  private async handlePaymentSucceeded(paymentIntent: any) {
    const reservationId = paymentIntent.metadata?.reservation_id;
    if (!reservationId) return;

    await this.prisma.booking.updateMany({
      where: { paymentIntentId: paymentIntent.id },
      data: { paymentStatus: 'succeeded', status: 'confirmed' },
    });

    this.logger.log(`Payment succeeded for reservation ${reservationId}`);
  }

  private async handlePaymentFailed(paymentIntent: any) {
    const reservationId = paymentIntent.metadata?.reservation_id;
    if (!reservationId) return;

    // Release the reservation on payment failure
    await this.reservationService.releaseExpiredReservation(reservationId);

    await this.prisma.booking.updateMany({
      where: { paymentIntentId: paymentIntent.id },
      data: { paymentStatus: 'failed', status: 'cancelled' },
    });

    this.logger.log(`Payment failed for reservation ${reservationId}, tickets released`);
  }
}
