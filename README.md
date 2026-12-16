# Event Ghuru — MERN + PostgreSQL Marketplace

Full-stack **MERN + PostgreSQL** conversion of all 38 Event Ghuru design system screens across the **Customer Marketplace**, **Organizer Studio**, and **Admin Control Center**.

## Dual-Database Architecture

| Database | ORM / ODM | Owned Domain Data |
|---|---|---|
| **PostgreSQL** | **Prisma** (`server/prisma/schema.prisma`) | ACID transactional models: `User`, `OrganizerProfile`, `Booking`, `Ticket`, `Payment`, `Refund`, `Payout`, `WishlistItem`, `PromoCode` |
| **MongoDB** | **Mongoose** (`server/src/models/mongo/`) | Flexible document models: `Event` (sessions, tiers, add-ons, lineup, transit), `SeatReservation`, `Review`, `Notification`, `ModerationReport`, `PlatformConfig` |

## Prerequisites & Local Setup

1. **Start PostgreSQL & MongoDB** (or update `.env` with cloud Postgres/Neon + MongoDB Atlas URIs):
   ```bash
   docker compose up -d
   ```
2. **Install dependencies**:
   ```bash
   npm run install:all
   ```
3. **Generate Prisma client, push schema & seed both databases**:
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
