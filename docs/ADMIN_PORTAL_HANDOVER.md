# Event Ghuru Admin Portal — Production Handover & Operations Guide

> **Brand & Design System**: Deep Navy (`#0B1026`), Electric Purple (`#7C3AED`), Vibrant Orange (`#FF6B1A`), Neutral Background (`#F7F7FB`)  
> **Currency & Locale**: INR (`₹`), Timezone `Asia/Kolkata` (`IST`, `+05:30`), Tax: GST  
> **Payments**: Razorpay (UPI, Cards, Netbanking, Wallets) & RazorpayX / Manual Bank File Payouts

---

## 1. Admin Modules Overview (Phases 1–12)

| Module | Route | Purpose |
| :--- | :--- | :--- |
| **Dashboard** | `/admin/dashboard` | Real-time KPI summary (GMV, Net Revenue, GST, Refunds, Tickets), IST comparison periods, Action Required SLA Queue, Live Pulse, Funnel & City/Category performance, System & Money Health probes |
| **Event Approval** | `/admin/approvals` | SLA-sorted review queue (`oldest` default), full event inspection preview, automated system checklist, explainable risk score, Request Changes diff on resubmission |
| **Moderation** | `/admin/moderation` | Grouped reports (`event`, `review`, `organizer`, `user`, `image`), hide/unpublish/warn/suspend actions, profanity/spam flagging, strikes, and appeal workflows |
| **Users (User 360)** | `/admin/users` | Server-side search/filters, User 360 profile (bookings, payments, refunds, sessions, risk flags), suspend/reactivate, force logout, masked PII reveal (`REVEAL_PII`), consented messaging |
| **Organizers & KYC** | `/admin/organizers` | Organizer 360 & score, per-document KYC verification (PAN, GSTIN, Reg, Address, Bank, ID), secure expiring doc viewer, bank-change 48h payout hold |
| **Payments** | `/admin/payments` | Multi-ID search (`orderId`, `razorpayPaymentId`, `UTR`), transaction timeline, amount breakup, gateway sync & webhook replay (no fake mark-paid backdoor), dispute visibility |
| **Refunds** | `/admin/refunds` | Razorpay refund execution, idempotent keys, policy breakup (Platform vs Organizer absorption), maker-checker for high-value refunds, bulk cancelled-event run preview & retry |
| **Analytics** | `/admin/analytics` | Real tracked conversion funnel (`Event Views -> Detail -> Checkout -> Attempt -> Success -> Check-in`), cohorts, realized LTV, sell-through curve, price bands, UTMs |
| **Payouts & Reconciliation** | `/admin/payouts` | Net payable engine, batch preview & exclusions, Maker-Checker runs, RazorpayX or Manual NEFT/IMPS CSV + UTR confirmation, Ledger & CA GST/TDS reports |
| **Report Builder & Schedules** | `/admin/reports` | 8 configurable datasets, column selection, masked/permission-gated PII, CSV / Excel (`.xlsx`) / PDF downloads, 24h background export jobs, Daily/Weekly/Monthly email schedules, Saved Views |
| **Settings** | `/admin/settings` | Effective-dated versioned pricing (Commission / Convenience Fee / GST), City & Category activation impact guards, Home Banners, Promo Coupons, Notification Templates, Feature Flags, Maintenance Mode |
| **Security, Audit & Health** | `/admin/security` | TOTP RFC 6238 2FA, recovery codes, Super Admin IP allowlist, active session revoke, immutable `AdminAuditLog` explorer, configurable anomaly thresholds & System Health history |

---

## 2. Granular Role & Permission Matrix (`server/src/constants/permissions.ts`)

| Role Preset | Core Access & Enforced Server-Side Boundaries |
| :--- | :--- |
| **`SUPER_ADMIN`** (`*`) | Full control across all modules, RBAC admin invites/2FA reset, IP allowlist, High-Impact Settings rollbacks, PII reveal (all audit-logged). |
| **`OPERATIONS`** | `VIEW_DASHBOARD`, `APPROVE_EVENTS`, `APPROVE_HIGH_RISK_EVENTS`, `REVIEW_KYC`, `SUSPEND_ORGANIZER`, `MANAGE_USERS`, `MODERATE_CONTENT`, `VIEW_PAYMENTS`, `VIEW_AUDIT_LOGS`, `EXPORT_REPORTS`. Cannot process refunds, execute payouts, manage admins, or edit high-impact fee rules. |
| **`FINANCE`** | `VIEW_DASHBOARD`, `VIEW_PAYMENTS`, `RECONCILE_PAYMENTS`, `MANAGE_PAYOUTS`, `APPROVE_PAYOUT_RUN`, `PROCESS_REFUNDS`, `APPROVE_HIGH_VALUE_REFUND`, `MANAGE_COMMISSION`, `VIEW_AUDIT_LOGS`, `EXPORT_REPORTS`. Cannot alter admin security rules or reveal masked customer PII unless explicitly granted `REVEAL_PII`. |
| **`MODERATOR`** | `VIEW_DASHBOARD`, `MODERATE_CONTENT`, `APPROVE_EVENTS` (standard risk only), `MANAGE_USERS`. Blocked from money movement, refunds, settings, exports, and PII reveal. |
| **`SUPPORT`** | Read-only: `VIEW_DASHBOARD`, `VIEW_PAYMENTS`. Server returns `403 Forbidden` on refunds, exports, PII reveal, KYC decisions, settings edits, and user mutations. |

*Note: Audit logs (`AdminAuditLog`) are strictly append-only; no `PATCH` or `DELETE` endpoint exists even for `SUPER_ADMIN`.*

---

## 3. Core Financial, Compliance & Money Policies

1. **Revenue & GMV Formula (Single Shared Definition)**:
   - **Gross GMV**: Sum of `totalInr` across `CONFIRMED` and `REFUNDED` orders inside the IST date window.
   - **Net Platform Revenue**: Sum of `commissionInr + convenienceFeeInr` minus refunded platform fee portions.
   - **GST**: Recorded separately (`gstInr`, 18% of convenience fee + 18% on organizer commission).
2. **Effective-Dated Settings Versioning**:
   - Commission overrides (Organizer Override > Category Override > Global Default), convenience fee %, and GST % are snapshotted onto each `Booking` at checkout (`commissionRateApplied`, `commissionInr`, `convenienceFeeInr`, `gstInr`). Updating settings applies only to future orders.
3. **Refund Policy & Maker-Checker**:
   - Supports `EVENT_CANCELLED`, `ORGANIZER_CANCELLED`, `CUSTOMER_WINDOW`, and `ADMIN_GOODWILL`.
   - High-value refunds exceeding the configured threshold (`highValueRefundThresholdInr`) transition to `APPROVED_AWAITING_CHECKER` and require a second admin with `APPROVE_HIGH_VALUE_REFUND`.
   - Executed idempotently against Razorpay `POST /v1/payments/{id}/refund`; double-clicking cannot double-refund.
4. **Organizer Settlement & Payout Policy (`DEFAULT_PAYOUT_POLICY`)**:
   - **Settlement Buffer**: Ticket proceeds unlock **2 days** after `eventStartAt`.
   - **Deductions**: Platform Commission + **18% GST on Commission** + **1% TDS** on eligible gross sales (`u/s 194-O` / marketplace withholding summary for CA review) − refund clawbacks − open dispute holds − prior paid/processing payouts.
   - **Threshold & Carry-Forward**: Positive balances below **₹500** or negative clawback balances automatically carry forward (`carryForwardInr`).
   - **Exclusions**: Suspended organizers, incomplete KYC (`kycStatus !== 'VERIFIED'`), 48-hour bank change security holds (`payoutHoldUntil`), or active disputes are automatically excluded from payout batches.
   - **Maker-Checker**: Creator of a payout batch (`MANAGE_PAYOUTS`) cannot execute (`APPROVE_PAYOUT_RUN`) the same batch.
5. **GST & TDS Reporting Disclaimer**:
   - All GST & TDS exports are clearly labeled as **system-generated summaries for Chartered Accountant (CA) review — not formal tax advice**.

---

## 4. Anomaly Alerts & Monitoring Meanings (`healthService.ts`)

| Alert | Trigger Condition | Action |
| :--- | :--- | :--- |
| **Payment Failure Spike** | Failure % across recent attempts exceeds configured threshold (`paymentFailureRateSpikePct`) | Inspect `/admin/payments` failure breakdown by method/gateway & Razorpay status. |
| **Refund Spike** | Refund rate exceeds threshold (`refundSpikePct`) | Check `/admin/refunds` & `/admin/approvals` for cancelled or mismanaged events. |
| **Webhook Silence** | No Razorpay webhook received within threshold window despite checkout activity | Verify webhook URL & secret in Razorpay Dashboard; run reconciliation sync on `/admin/payments`. |
| **Zero Bookings Peak Anomaly** | Active live events exist during peak IST window with zero confirmed bookings | Check `/admin/security` system health probes (Postgres / Mongo / Razorpay checkout API). |
| **Scheduled Report Failure** | Scheduled report generation or email dispatch fails | Raises `CRITICAL` admin notification on `/admin/reports?tab=schedules`; verify `EMAIL_WEBHOOK_URL` or filter rules. |

---

## 5. Environment & Deployment Checklist (No Secrets Included)

Configure the following in production `.env`:

- **Database & Security**:
  - `DATABASE_URL` — Neon Serverless PostgreSQL connection string (`npx prisma db push` or `prisma migrate deploy`)
  - `DIRECT_URL` *(optional)* — Direct non-pooled Neon connection URL for Prisma migrations if needed
  - `JWT_SECRET` — strong random 64+ char secret
  - `CLIENT_URL` — allowed CORS origin (e.g. `https://admin.eventghuru.in`)
- **Razorpay & RazorpayX**:
  - `RAZORPAY_KEY_ID` & `RAZORPAY_KEY_SECRET` — Live/Test API credentials
  - `RAZORPAY_WEBHOOK_SECRET` — Webhook HMAC-SHA256 verification secret for `/api/webhooks/razorpay`
  - `RAZORPAYX_ACCOUNT_NUMBER` *(optional)* — Required for automated RazorpayX vendor payouts; when omitted, payouts operate transparently in **`MANUAL_BANK_FILE`** mode with NEFT/IMPS CSV download + manual UTR entry.
- **Notifications & Scheduled Reports**:
  - `EMAIL_WEBHOOK_URL` & `EMAIL_WEBHOOK_SECRET` — Email relay endpoint for scheduled report attachments & digests
  - `EMAIL_FROM` — Sender address (e.g. `reports@eventghuru.in`)
  - Optional SMS/WhatsApp provider webhooks (currently surfaced honestly as `"Not configured"` in System Health until configured).

---

## 6. Known Honest Limitations & Production Notes

1. **Email Relay / SMTP Transport**: `nodemailer` is not bundled by default; external email dispatch uses `EMAIL_WEBHOOK_URL` HTTP relay. If unconfigured, scheduled report runs generate the full report totals and audit/notification entries, flag `FAILED` delivery honestly, and raise a `CRITICAL` admin alert rather than faking delivery.
2. **SMS & WhatsApp Integrations**: In-app notifications (`NotificationModel`) are always written; external SMS/WhatsApp gateway calls require configuring provider credentials and remain honestly marked `"Not configured"` on `/admin/security` Health Details otherwise.
3. **Background Jobs Architecture**: Export jobs (`ExportJobModel`) and the 15-minute Scheduled Reports runner run in-process within the Node server (`setImmediate` / `setInterval`). For multi-instance horizontal scaling behind a load balancer, extract `startScheduledReportsRunner` into a dedicated single-worker cron/queue container (e.g., BullMQ + Redis) so schedules do not trigger twice across replicas.
4. **Live Database Verification Note**: Automated suites (`npm test`) run cleanly with Express HTTP & pure calculation/RBAC validation even when local Postgres/Mongo daemons are stopped; before production go-live, run `npx prisma db push && npm run seed` against running PostgreSQL + MongoDB instances and execute a live Razorpay test-mode webhook + payout cycle.
