# Event Ghuru — React + Node.js + Neon PostgreSQL Marketplace

Full-stack conversion of Event Ghuru across the **Customer Marketplace**, **Organizer Studio**, and **Admin Control Center**, backed by **Neon Serverless PostgreSQL** + **Prisma ORM**.

## Database Architecture

| Database | ORM | Owned Domain Data |
|---|---|---|
| **Neon PostgreSQL** | **Prisma** (`server/prisma/schema.prisma`) | All relational & JSONB entities: `User`, `OrganizerProfile`, `Booking`, `Ticket`, `Payment`, `Refund`, `Payout`, `WishlistItem`, `PromoCode`, `Event`, `SeatReservation`, `Review`, `Notification`, `ModerationReport`, `PlatformConfig`, `AnalyticsEvent`, `HealthSnapshot`, `ExportJob`, `ScheduledReport`, `SavedView`, `AdminAuditLog` |

## Prerequisites & Local Setup

1. **Configure `.env`** with your Neon Serverless PostgreSQL `DATABASE_URL` (and optional `DIRECT_URL`) or run local PostgreSQL:
   ```bash
   docker compose up -d
   ```
2. **Install dependencies**:
   ```bash
   npm run install:all
   ```
3. **Generate Prisma client, push schema & seed PostgreSQL**:
   ```bash
   npm run db:generate
   npm run db:push
   npm run seed
   ```
4. **Run API + React dev servers**:
   ```bash
   npm run dev
   ```
   - Web App: `http://localhost:5173`
   - Express API: `http://localhost:5000`

## Seeded Accounts & Promo Codes

- **Customer**: `aarav@eventghuru.in` / `password123`
- **Organizer**: `organizer@eventghuru.in` / `password123`
- **Admin (2FA)**: `admin@eventghuru.in` / `admin123` (2FA Code: `482910`)
- **Promo Codes**: `GHURU100` (₹100 off) • `EARLY15` (15% off up to ₹500)
