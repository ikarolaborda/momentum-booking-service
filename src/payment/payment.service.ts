import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';

interface CreatePaymentIntentParams {
  amount: number;
  currency: string;
  paymentMethodId?: string;
  metadata: Record<string, string>;
}

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);
  private stripe: Stripe | null = null;

  constructor(private configService: ConfigService) {
    const secretKey = this.configService.get('STRIPE_SECRET_KEY');
    if (secretKey && !secretKey.startsWith('sk_test_xxx')) {
      this.stripe = new Stripe(secretKey, {
        apiVersion: '2025-03-31.basil' as any,
      });
    } else {
      this.logger.warn('Stripe not configured - using mock payment provider');
    }
  }

  async createPaymentIntent(params: CreatePaymentIntentParams): Promise<{ id: string; status: string; client_secret: string }> {
    if (!this.stripe) {
      // Mock payment for development
      return {
        id: `pi_mock_${Date.now()}`,
        status: 'succeeded',
        client_secret: `cs_mock_${Date.now()}`,
      };
    }

    const intent = await this.stripe.paymentIntents.create({
      amount: params.amount,
      currency: params.currency,
      payment_method: params.paymentMethodId,
      metadata: params.metadata,
      confirm: !!params.paymentMethodId,
    });

    return {
      id: intent.id,
      status: intent.status,
      client_secret: intent.client_secret || '',
    };
  }

  async verifyWebhookSignature(payload: string | Buffer, signature: string): Promise<Stripe.Event | null> {
    if (!this.stripe) {
      return JSON.parse(typeof payload === 'string' ? payload : payload.toString());
    }

    const webhookSecret = this.configService.get('STRIPE_WEBHOOK_SECRET', '');
    return this.stripe.webhooks.constructEvent(payload, signature, webhookSecret);
  }
}
