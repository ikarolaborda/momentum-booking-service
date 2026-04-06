import { Module } from '@nestjs/common';
import { PaymentService } from './payment.service';
import { WebhookController } from './webhook.controller';

@Module({
  controllers: [WebhookController],
  providers: [PaymentService],
  exports: [PaymentService],
})
export class PaymentModule {}
