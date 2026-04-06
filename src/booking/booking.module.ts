import { Module } from '@nestjs/common';
import { BookingController } from './booking.controller';
import { BookingService } from './booking.service';
import { ReservationModule } from '../reservation/reservation.module';
import { PaymentModule } from '../payment/payment.module';

@Module({
  imports: [ReservationModule, PaymentModule],
  controllers: [BookingController],
  providers: [BookingService],
  exports: [BookingService],
})
export class BookingModule {}
