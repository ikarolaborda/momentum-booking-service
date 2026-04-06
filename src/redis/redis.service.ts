import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis;
  private subscriber: Redis;

  constructor(private configService: ConfigService) {
    const config = {
      host: this.configService.get('REDIS_HOST', 'localhost'),
      port: this.configService.get('REDIS_PORT', 6379),
      password: this.configService.get('REDIS_PASSWORD', undefined),
      retryStrategy: (times: number) => Math.min(times * 50, 2000),
    };
    this.client = new Redis(config);
    this.subscriber = new Redis(config);
  }

  async onModuleInit() {
    this.logger.log('Redis connected');
  }

  async onModuleDestroy() {
    await this.client.quit();
    await this.subscriber.quit();
  }

  getClient(): Redis {
    return this.client;
  }

  getSubscriber(): Redis {
    return this.subscriber;
  }

  async setReservation(reservationId: string, data: Record<string, unknown>, ttlSeconds: number): Promise<void> {
    const key = `reservation:${reservationId}`;
    await this.client.setex(key, ttlSeconds, JSON.stringify(data));
  }

  async getReservation(reservationId: string): Promise<Record<string, unknown> | null> {
    const key = `reservation:${reservationId}`;
    const data = await this.client.get(key);
    if (!data) return null;
    return JSON.parse(data);
  }

  async deleteReservation(reservationId: string): Promise<void> {
    const key = `reservation:${reservationId}`;
    await this.client.del(key);
  }

  async getReservationTTL(reservationId: string): Promise<number> {
    const key = `reservation:${reservationId}`;
    return this.client.ttl(key);
  }
}
