import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { ReservationService } from './reservation.service';

@Injectable()
export class ReservationCleanupService implements OnModuleInit {
  private readonly logger = new Logger(ReservationCleanupService.name);

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    private reservationService: ReservationService,
  ) {}

  async onModuleInit() {
    // Subscribe to Redis keyspace notifications for reservation expiry
    const subscriber = this.redis.getSubscriber();
    await subscriber.subscribe('__keyevent@0__:expired');
    subscriber.on('message', async (_channel: string, key: string) => {
      if (key.startsWith('reservation:')) {
        const reservationId = key.replace('reservation:', '');
        await this.reservationService.releaseExpiredReservation(reservationId);
      }
    });
    this.logger.log('Subscribed to Redis keyspace expiry notifications');
  }

  /**
   * Backup cleanup job that runs every minute.
   * Catches any reservations that might have been missed by Redis keyspace notifications.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async cleanupExpiredReservations() {
    const ttlSeconds = parseInt(process.env.RESERVATION_TTL_SECONDS || '420', 10);
    const cutoff = new Date(Date.now() - ttlSeconds * 1000);

    const staleReservations = await this.prisma.$queryRaw<Array<{ reservation_id: string }>>`
      SELECT DISTINCT reservation_id
      FROM tickets
      WHERE status = 'reserved'
        AND reserved_at < ${cutoff}
        AND reservation_id IS NOT NULL
    `;

    for (const { reservation_id } of staleReservations) {
      // Verify it's actually expired in Redis (not just old)
      const exists = await this.redis.getReservation(reservation_id);
      if (!exists) {
        await this.reservationService.releaseExpiredReservation(reservation_id);
      }
    }

    if (staleReservations.length > 0) {
      this.logger.log(`Cleanup: processed ${staleReservations.length} stale reservations`);
    }
  }
}
