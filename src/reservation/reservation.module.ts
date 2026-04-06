import { Module } from '@nestjs/common';
import { ReservationController } from './reservation.controller';
import { ReservationService } from './reservation.service';
import { ReservationCleanupService } from './reservation-cleanup.service';

@Module({
  controllers: [ReservationController],
  providers: [ReservationService, ReservationCleanupService],
  exports: [ReservationService],
})
export class ReservationModule {}
