# Momentum Booking Service

Handles ticket reservations with Redis TTL, payment processing via Stripe, and concurrency-safe booking for the Momentum ticketing platform.

## Features
- Atomic ticket reservation with SELECT FOR UPDATE SKIP LOCKED
- Redis TTL-based reservation expiry (7 minutes)
- Stripe payment integration (with mock fallback)
- Idempotency keys for safe retries
- Reservation cleanup via Redis keyspace notifications + cron backup
- Webhook handling for payment events

## Setup
```bash
npm install
cp .env.example .env
npx prisma generate
npx prisma migrate deploy
npm run start:dev
```

## Endpoints
| Method | Path | Description |
|--------|------|-------------|
| POST | /reserve | Reserve tickets |
| POST | /booking | Finalize booking with payment |
| POST | /webhooks/stripe | Stripe webhook handler |
| GET | /health | Health check |
| GET | /docs | Swagger UI |

## Concurrency Safety
This service uses pessimistic locking (FOR UPDATE SKIP LOCKED) to prevent double-booking. See [booking-consistency-strategy.md](../../docs/architecture/booking-consistency-strategy.md) for details.

## Database
This service requires the `@momentum/database` Prisma schema. Copy or link the `prisma/` directory from the database package.

## Testing
```bash
npm test
```
