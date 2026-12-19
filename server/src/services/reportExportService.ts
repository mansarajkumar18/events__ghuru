import crypto from 'node:crypto';
import type { Request } from 'express';
import { prisma } from '../config/postgres.js';
import type { AuthUser } from '../middleware/auth.js';
import { maskBankLast4, maskEmail, maskGstin, maskPan, maskPhone } from '../utils/privacy.js';
import { buildCsvBuffer, buildPdfSummaryBuffer, buildXlsxBuffer } from '../utils/exportFormatters.js';
import { asJsonArray, withMongoId } from '../utils/prismaCompat.js';
import { writeAuditLog } from './auditLogService.js';
import { dispatchReportEmail } from './emailService.js';
import { getActionRequiredQueue, resolveDateWindow } from './metricsService.js';
import { getFinanceLedgerAndTaxReports } from './payoutService.js';

export type ReportType =
  | 'bookings'
  | 'payments'
  | 'refunds'
  | 'payouts'
  | 'events'
  | 'organizers'
  | 'users'
  | 'gst_tds_summary';

export interface ReportColumnDef {
  key: string;
  label: string;
  pii?: boolean;
}

export interface ReportDefinition {
  type: ReportType;
  label: string;
  description: string;
  supportsPdf: boolean;
  columns: ReportColumnDef[];
}

export const REPORT_DEFINITIONS: Record<ReportType, ReportDefinition> = {
  bookings: {
    type: 'bookings',
    label: 'Bookings & Ticket Orders',
    description: 'Order-level revenue, convenience fee, GST, commission, and ticket counts.',
    supportsPdf: true,
    columns: [
      { key: 'bookingCode', label: 'Booking Code' },
      { key: 'eventTitle', label: 'Event Title' },
      { key: 'city', label: 'City' },
      { key: 'category', label: 'Category' },
      { key: 'attendeeName', label: 'Attendee Name', pii: true },
      { key: 'attendeeEmail', label: 'Email', pii: true },
      { key: 'attendeePhone', label: 'Phone', pii: true },
      { key: 'quantity', label: 'Tickets' },
      { key: 'subtotalInr', label: 'Ticket Subtotal (INR)' },
      { key: 'convenienceFeeInr', label: 'Conv Fee (INR)' },
      { key: 'gstInr', label: 'GST (INR)' },
      { key: 'commissionInr', label: 'Commission (INR)' },
      { key: 'totalInr', label: 'Total Paid (INR)' },
      { key: 'status', label: 'Status' },
      { key: 'createdAt', label: 'Booked At (IST)' },
    ],
  },
  payments: {
    type: 'payments',
    label: 'Payments & Gateway Ledger',
    description: 'Gateway attempts, UPI/Card/Netbanking methods, reconciliation status, and failures.',
    supportsPdf: true,
    columns: [
      { key: 'paymentId', label: 'Payment ID' },
      { key: 'razorpayPaymentId', label: 'Razorpay Payment ID' },
      { key: 'razorpayOrderId', label: 'Razorpay Order ID' },
      { key: 'bookingCode', label: 'Booking Code' },
      { key: 'customerEmail', label: 'Customer Email', pii: true },
      { key: 'method', label: 'Method' },
      { key: 'status', label: 'Status' },
      { key: 'amountInr', label: 'Amount (INR)' },
      { key: 'reconciliationStatus', label: 'Reconciliation' },
      { key: 'failureReason', label: 'Failure Reason' },
      { key: 'createdAt', label: 'Timestamp' },
    ],
  },
  refunds: {
    type: 'refunds',
    label: 'Refunds & Policy Breakup',
    description: 'Processed/pending refunds, gateway IDs, and platform vs organizer absorption.',
    supportsPdf: true,
    columns: [
      { key: 'refundId', label: 'Refund ID' },
      { key: 'razorpayRefundId', label: 'Razorpay Refund ID' },
      { key: 'bookingCode', label: 'Booking Code' },
      { key: 'eventTitle', label: 'Event Title' },
      { key: 'customerEmail', label: 'Customer Email', pii: true },
      { key: 'policyType', label: 'Policy' },
      { key: 'amountInr', label: 'Refund (INR)' },
      { key: 'organizerBearInr', label: 'Organizer Bear (INR)' },
      { key: 'platformBearInr', label: 'Platform Bear (INR)' },
      { key: 'status', label: 'Status' },
      { key: 'reason', label: 'Reason' },
      { key: 'processedAt', label: 'Processed At' },
    ],
  },
  payouts: {
    type: 'payouts',
    label: 'Organizer Payouts & UTRs',
    description: 'Batch disbursements, GST on commission, TDS deductions, and UTR references.',
    supportsPdf: true,
    columns: [
      { key: 'payoutRef', label: 'Payout Ref' },
      { key: 'batchId', label: 'Batch ID' },
      { key: 'organizerName', label: 'Organizer' },
      { key: 'transferMode', label: 'Mode' },
      { key: 'utr', label: 'UTR Reference' },
      { key: 'grossSalesInr', label: 'Gross Sales (INR)' },
      { key: 'commissionInr', label: 'Commission (INR)' },
      { key: 'gstOnCommissionInr', label: 'GST on Comm (INR)' },
      { key: 'tdsInr', label: 'TDS (INR)' },
      { key: 'refundDeductionInr', label: 'Refund Clawback (INR)' },
      { key: 'amountInr', label: 'Net Paid (INR)' },
      { key: 'status', label: 'Status' },
      { key: 'settledAt', label: 'Settled At' },
    ],
  },
  events: {
    type: 'events',
    label: 'Events & Inventory Utilization',
    description: 'Event approval status, city/category, capacity vs sold seats, and revenue.',
    supportsPdf: true,
    columns: [
      { key: 'eventId', label: 'Event ID' },
      { key: 'title', label: 'Title' },
      { key: 'city', label: 'City' },
      { key: 'category', label: 'Category' },
      { key: 'organizerName', label: 'Organizer' },
      { key: 'status', label: 'Status' },
      { key: 'capacity', label: 'Total Capacity' },
      { key: 'soldSeats', label: 'Sold Seats' },
      { key: 'gmvInr', label: 'Event GMV (INR)' },
      { key: 'startAt', label: 'Event Start' },
    ],
  },
  organizers: {
    type: 'organizers',
    label: 'Organizers & KYC Compliance',
    description: 'KYC status, commission rate, bank verification, and live events count.',
    supportsPdf: true,
    columns: [
      { key: 'organizerId', label: 'Organizer ID' },
      { key: 'brandName', label: 'Brand Name' },
      { key: 'legalName', label: 'Legal Name' },
      { key: 'email', label: 'Contact Email', pii: true },
      { key: 'pan', label: 'PAN', pii: true },
      { key: 'gstin', label: 'GSTIN', pii: true },
      { key: 'bankLast4', label: 'Bank Account' },
      { key: 'kycStatus', label: 'KYC Status' },
      { key: 'status', label: 'Account Status' },
      { key: 'commissionPercent', label: 'Commission %' },
      { key: 'eventsCount', label: 'Events Count' },
    ],
  },
  users: {
    type: 'users',
    label: 'Customers & Cohort Spend',
    description: 'User directory with spend totals, booking counts, city, and risk status.',
    supportsPdf: true,
    columns: [
      { key: 'userId', label: 'User ID' },
      { key: 'name', label: 'Name' },
      { key: 'email', label: 'Email', pii: true },
      { key: 'phone', label: 'Phone', pii: true },
      { key: 'city', label: 'City' },
      { key: 'status', label: 'Status' },
      { key: 'ordersCount', label: 'Confirmed Orders' },
      { key: 'totalSpendInr', label: 'Total Spend (INR)' },
      { key: 'createdAt', label: 'Joined At' },
    ],
  },
  gst_tds_summary: {
    type: 'gst_tds_summary',
    label: 'GST & TDS CA Tax Summary',
    description: 'System-generated GST on commission, convenience fee GST, and 1% TDS summary for CA review.',
    supportsPdf: true,
    columns: [
      { key: 'organizerName', label: 'Organizer' },
      { key: 'legalName', label: 'Legal Name' },
      { key: 'pan', label: 'PAN', pii: true },
      { key: 'gstin', label: 'GSTIN', pii: true },
      { key: 'grossSalesInr', label: 'Gross Sales (INR)' },
      { key: 'commissionInr', label: 'Commission (INR)' },
      { key: 'gstOnCommissionInr', label: 'GST on Comm (INR)' },
      { key: 'buyerConvenienceGstInr', label: 'Buyer Conv GST (INR)' },
      { key: 'tdsDeductedInr', label: 'TDS Deducted (INR)' },
    ],
  },
};

export interface ReportFilters {
  range?: string;
  from?: string;
  to?: string;
  city?: string;
  category?: string;
  organizer?: string;
  status?: string;
}

export function resolveReportColumns(
  reportType: ReportType,
  requestedColumns?: string[]
): ReportColumnDef[] {
  const def = REPORT_DEFINITIONS[reportType];
  if (!requestedColumns || requestedColumns.length === 0) return def.columns;
  const reqSet = new Set(requestedColumns);
  const filtered = def.columns.filter((c) => reqSet.has(c.key));
  return filtered.length > 0 ? filtered : def.columns;
}

export function renderReportBuffer(params: {
  reportType: ReportType;
  format: 'csv' | 'xlsx' | 'pdf';
  headers: ReportColumnDef[];
  rows: Array<Record<string, unknown>>;
  totals: Record<string, unknown>;
  filters: ReportFilters;
}): { buffer: Buffer; mimeType: string; extension: string } {
  const def = REPORT_DEFINITIONS[params.reportType];
  if (params.format === 'xlsx') {
    return {
      buffer: buildXlsxBuffer(def.label, params.headers, params.rows),
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      extension: 'xlsx',
    };
  }
  if (params.format === 'pdf') {
    const summaryLines = Object.entries(params.totals).map(([k, v]) => `${k}: ${String(v)}`);
    const meta = [
      `Generated (IST): ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`,
      `Range: ${params.filters.range || '30d'} | City: ${params.filters.city || 'All'} | Category: ${params.filters.category || 'All'} | Status: ${params.filters.status || 'All'}`,
      params.reportType === 'gst_tds_summary'
        ? 'Note: System-generated summary for CA review - not tax advice.'
        : 'Confidential Event Ghuru Admin Report',
    ];
    return {
      buffer: buildPdfSummaryBuffer({
        title: def.label,
        subtitle: def.description,
        metadataLines: meta,
        summaryLines,
        headers: params.headers,
        rows: params.rows,
      }),
      mimeType: 'application/pdf',
      extension: 'pdf',
    };
  }
  return {
    buffer: buildCsvBuffer(params.headers, params.rows),
    mimeType: 'text/csv; charset=utf-8',
    extension: 'csv',
  };
}

export async function generateReportDataset(params: {
  reportType: ReportType;
  filters: ReportFilters;
  columns?: string[];
  includePii: boolean;
}) {
  const def = REPORT_DEFINITIONS[params.reportType];
  if (!def) throw new Error(`Unsupported reportType: ${params.reportType}`);
  const headers = resolveReportColumns(params.reportType, params.columns);
  const window = resolveDateWindow(params.filters.range || '30d', params.filters.from, params.filters.to);
  const cityFilter =
    params.filters.city && params.filters.city !== 'All' ? params.filters.city.trim() : undefined;
  const catFilter =
    params.filters.category && params.filters.category !== 'All'
      ? params.filters.category.trim()
      : undefined;
  const statusFilter =
    params.filters.status && params.filters.status !== 'All'
      ? params.filters.status.trim().toUpperCase()
      : undefined;
  const orgSearch = params.filters.organizer?.trim().toLowerCase() || undefined;

  let rows: Array<Record<string, unknown>> = [];
  let totals: Record<string, unknown> = {};

  if (params.reportType === 'bookings') {
    const [bookings, events] = await Promise.all([
      prisma.booking.findMany({
        where: {
          createdAt: { gte: window.start, lte: window.end },
          ...(statusFilter ? { status: statusFilter as never } : {}),
        },
        include: {
          user: { select: { name: true, email: true, phone: true } },
          _count: { select: { tickets: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 5000,
      }),
      prisma.event.findMany({
        select: { id: true, city: true, category: true, organizerPgId: true, organizerName: true },
      }),
    ]);
    const evMap = new Map(events.map((e) => [e.id, e]));
    const filtered = bookings.filter((b) => {
      const ev = evMap.get(b.eventMongoId);
      const city = b.city || ev?.city || '';
      const cat = ev?.category || '';
      const orgName = ev?.organizerName || '';
      if (cityFilter && city.toLowerCase() !== cityFilter.toLowerCase()) return false;
      if (catFilter && cat.toLowerCase() !== catFilter.toLowerCase()) return false;
      if (orgSearch && !orgName.toLowerCase().includes(orgSearch)) return false;
      return true;
    });
    rows = filtered.map((b) => {
      const ev = evMap.get(b.eventMongoId);
      const email = b.attendeeEmail || b.user?.email || '';
      const phone = b.attendeePhone || b.user?.phone || '';
      return {
        bookingCode: b.bookingCode,
        eventTitle: b.eventTitle,
        city: b.city || ev?.city || '—',
        category: ev?.category || '—',
        attendeeName: params.includePii ? b.attendeeName : `${b.attendeeName.slice(0, 2)}***`,
        attendeeEmail: params.includePii ? email : maskEmail(email),
        attendeePhone: params.includePii ? phone : maskPhone(phone),
        quantity: b._count.tickets || 1,
        subtotalInr: b.subtotalInr,
        convenienceFeeInr: b.convenienceFeeInr,
        gstInr: b.gstInr,
        commissionInr: b.commissionInr,
        totalInr: b.totalInr,
        status: b.status,
        createdAt: b.createdAt.toISOString(),
      };
    });
    const success = filtered.filter((b) => b.status === 'CONFIRMED' || b.status === 'REFUNDED');
    totals = {
      rowCount: rows.length,
      confirmedOrRefundedOrders: success.length,
      grossGmvInr: success.reduce((s, b) => s + b.totalInr, 0),
      totalCommissionInr: success.reduce((s, b) => s + b.commissionInr, 0),
      totalGstInr: success.reduce((s, b) => s + b.gstInr, 0),
      ticketsSold: success.reduce((s, b) => s + (b._count.tickets || 1), 0),
    };
  } else if (params.reportType === 'payments') {
    const [payments, events] = await Promise.all([
      prisma.payment.findMany({
        where: {
          paidAt: { gte: window.start, lte: window.end },
          ...(statusFilter ? { status: statusFilter as never } : {}),
        },
        include: {
          booking: {
            select: {
              bookingCode: true,
              eventMongoId: true,
              city: true,
              user: { select: { email: true } },
            },
          },
        },
        orderBy: { paidAt: 'desc' },
        take: 5000,
      }),
      prisma.event.findMany({ select: { id: true, category: true } }),
    ]);
    const evCatMap = new Map(events.map((e) => [e.id, e.category]));
    const filtered = payments.filter((p) => {
      const cat = evCatMap.get(p.booking.eventMongoId) || '';
      if (cityFilter && (p.booking.city || '').toLowerCase() !== cityFilter.toLowerCase())
        return false;
      if (catFilter && cat.toLowerCase() !== catFilter.toLowerCase()) return false;
      return true;
    });
    rows = filtered.map((p) => {
      const email = p.booking.user?.email || '';
      return {
        paymentId: p.id,
        razorpayPaymentId: p.razorpayPaymentId || '—',
        razorpayOrderId: p.razorpayOrderId || '—',
        bookingCode: p.booking.bookingCode,
        customerEmail: params.includePii ? email : maskEmail(email),
        method: p.method || '—',
        status: p.status,
        amountInr: p.amountInr,
        reconciliationStatus: p.reconciliationStatus,
        failureReason: p.failureReason || '—',
        createdAt: p.paidAt.toISOString(),
      };
    });
    const paid = filtered.filter((p) => p.status === 'CAPTURED' || p.status === 'REFUNDED');
    totals = {
      rowCount: rows.length,
      successfulPayments: paid.length,
      successfulVolumeInr: paid.reduce((s, p) => s + p.amountInr, 0),
      failedPayments: filtered.filter((p) => p.status === 'FAILED').length,
      mismatchCount: filtered.filter((p) => p.reconciliationStatus !== 'MATCHED').length,
    };
  } else if (params.reportType === 'refunds') {
    const [refunds, events] = await Promise.all([
      prisma.refund.findMany({
        where: {
          requestedAt: { gte: window.start, lte: window.end },
          ...(statusFilter ? { status: statusFilter as never } : {}),
        },
        include: {
          booking: {
            select: {
              bookingCode: true,
              eventTitle: true,
              eventMongoId: true,
              city: true,
              user: { select: { email: true } },
            },
          },
        },
        orderBy: { requestedAt: 'desc' },
        take: 5000,
      }),
      prisma.event.findMany({ select: { id: true, category: true } }),
    ]);
    const evCatMap = new Map(events.map((e) => [e.id, e.category]));
    const filtered = refunds.filter((r) => {
      const cat = evCatMap.get(r.booking.eventMongoId) || '';
      if (cityFilter && (r.booking.city || '').toLowerCase() !== cityFilter.toLowerCase())
        return false;
      if (catFilter && cat.toLowerCase() !== catFilter.toLowerCase()) return false;
      return true;
    });
    rows = filtered.map((r) => {
      const email = r.booking.user?.email || '';
      return {
        refundId: r.id,
        razorpayRefundId: r.razorpayRefundId || '—',
        bookingCode: r.booking.bookingCode,
        eventTitle: r.booking.eventTitle,
        customerEmail: params.includePii ? email : maskEmail(email),
        policyType: r.policyCategory,
        amountInr: r.amountInr,
        organizerBearInr: r.organizerBearInr,
        platformBearInr: r.platformBearInr,
        status: r.status,
        reason: r.reason,
        processedAt: r.processedAt ? r.processedAt.toISOString() : '—',
      };
    });
    const processed = filtered.filter((r) => r.status === 'PROCESSED');
    totals = {
      rowCount: rows.length,
      processedCount: processed.length,
      processedRefundInr: processed.reduce((s, r) => s + r.amountInr, 0),
      pendingAmountInr: filtered
        .filter((r) => r.status === 'PENDING' || r.status === 'APPROVED')
        .reduce((s, r) => s + r.amountInr, 0),
    };
  } else if (params.reportType === 'payouts') {
    const payouts = await prisma.payout.findMany({
      where: {
        createdAt: { gte: window.start, lte: window.end },
        ...(statusFilter ? { status: statusFilter as never } : {}),
      },
      include: { organizer: { select: { brandName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    const filtered = payouts.filter((p) =>
      orgSearch ? p.organizer.brandName.toLowerCase().includes(orgSearch) : true
    );
    rows = filtered.map((p) => ({
      payoutRef: p.payoutRef,
      batchId: p.batchId || '—',
      organizerName: p.organizer.brandName,
      transferMode: p.transferMode,
      utr: p.utr || '—',
      grossSalesInr: p.grossSalesInr,
      commissionInr: p.commissionInr,
      gstOnCommissionInr: p.gstOnCommissionInr,
      tdsInr: p.tdsInr,
      refundDeductionInr: p.refundDeductionInr,
      amountInr: p.amountInr,
      status: p.status,
      settledAt: p.settledAt ? p.settledAt.toISOString() : '—',
    }));
    totals = {
      rowCount: rows.length,
      totalPayoutAmountInr: filtered.reduce((s, p) => s + p.amountInr, 0),
      totalTdsInr: filtered.reduce((s, p) => s + p.tdsInr, 0),
      settledCount: filtered.filter((p) => p.status === 'PAID').length,
    };
  } else if (params.reportType === 'events') {
    const events = await prisma.event.findMany({
      where: {
        ...(cityFilter ? { city: { equals: cityFilter, mode: 'insensitive' } } : {}),
        ...(catFilter ? { category: { equals: catFilter, mode: 'insensitive' } } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 2000,
    });
    const bookings = await prisma.booking.findMany({
      where: { status: { in: ['CONFIRMED', 'REFUNDED'] } },
      select: {
        eventMongoId: true,
        totalInr: true,
        _count: { select: { tickets: true } },
      },
    });
    const byEv = new Map<string, { sold: number; gmv: number }>();
    for (const b of bookings) {
      const cur = byEv.get(b.eventMongoId) || { sold: 0, gmv: 0 };
      cur.sold += b._count.tickets || 1;
      cur.gmv += b.totalInr;
      byEv.set(b.eventMongoId, cur);
    }
    const filtered = events.filter((e) =>
      orgSearch ? (e.organizerName || '').toLowerCase().includes(orgSearch) : true
    );
    rows = filtered.map((e) => {
      const stats = byEv.get(e.id) || { sold: 0, gmv: 0 };
      const cap = asJsonArray<{ capacity?: number }>(e.ticketTiers).reduce(
        (s, t) => s + (t.capacity || 0),
        0
      );
      return {
        eventId: e.id,
        title: e.title,
        city: e.city,
        category: e.category,
        organizerName: e.organizerName,
        status: e.status,
        capacity: cap,
        soldSeats: stats.sold,
        gmvInr: stats.gmv,
        startAt: e.startAt ? new Date(e.startAt).toISOString() : '—',
      };
    });
    totals = {
      rowCount: rows.length,
      totalCapacity: rows.reduce((s, r) => s + Number(r.capacity || 0), 0),
      totalSoldSeats: rows.reduce((s, r) => s + Number(r.soldSeats || 0), 0),
      totalGmvInr: rows.reduce((s, r) => s + Number(r.gmvInr || 0), 0),
    };
  } else if (params.reportType === 'organizers') {
    const [orgs, events] = await Promise.all([
      prisma.organizerProfile.findMany({
        include: { user: { select: { email: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.event.findMany({ select: { organizerPgId: true } }),
    ]);
    const evCounts = new Map<string, number>();
    for (const e of events) {
      if (e.organizerPgId) evCounts.set(e.organizerPgId, (evCounts.get(e.organizerPgId) || 0) + 1);
    }
    const filtered = orgs.filter((o) => {
      if (statusFilter && o.kycStatus !== statusFilter && o.status !== statusFilter) return false;
      if (orgSearch && !o.brandName.toLowerCase().includes(orgSearch)) return false;
      return true;
    });
    rows = filtered.map((o) => ({
      organizerId: o.id,
      brandName: o.brandName,
      legalName: o.legalName,
      email: params.includePii ? o.user.email : maskEmail(o.user.email),
      pan: params.includePii ? o.pan : maskPan(o.pan),
      gstin: params.includePii ? o.gstin || '—' : maskGstin(o.gstin),
      bankLast4: maskBankLast4(o.bankAccountLast4),
      kycStatus: o.kycStatus,
      status: o.status,
      commissionPercent: o.commissionRate ?? 8,
      eventsCount: evCounts.get(o.userId) || 0,
    }));
    totals = {
      rowCount: rows.length,
      verifiedCount: filtered.filter((o) => o.kycStatus === 'VERIFIED').length,
      pendingCount: filtered.filter((o) => o.kycStatus === 'PENDING').length,
    };
  } else if (params.reportType === 'users') {
    const users = await prisma.user.findMany({
      where: {
        role: 'USER',
        createdAt: { gte: window.start, lte: window.end },
        ...(cityFilter ? { city: { equals: cityFilter, mode: 'insensitive' } } : {}),
        ...(statusFilter ? { status: statusFilter as never } : {}),
      },
      include: {
        bookings: {
          where: { status: { in: ['CONFIRMED', 'REFUNDED'] } },
          select: { totalInr: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    rows = users.map((u) => ({
      userId: u.id,
      name: u.name,
      email: params.includePii ? u.email : maskEmail(u.email),
      phone: params.includePii ? u.phone || '—' : maskPhone(u.phone),
      city: u.city || '—',
      status: u.status,
      ordersCount: u.bookings.length,
      totalSpendInr: u.bookings.reduce((s, b) => s + b.totalInr, 0),
      createdAt: u.createdAt.toISOString(),
    }));
    totals = {
      rowCount: rows.length,
      totalSpendInr: rows.reduce((s, r) => s + Number(r.totalSpendInr || 0), 0),
    };
  } else {
    // gst_tds_summary — uses exact shared CA summary from Phase 11 payoutService
    const taxReport = await getFinanceLedgerAndTaxReports({
      range: params.filters.range || '30d',
      from: params.filters.from,
      to: params.filters.to,
    });
    rows = taxReport.taxSummaries.map((t) => ({
      organizerName: t.organizerName,
      legalName: t.legalName,
      pan: t.panMasked,
      gstin: t.gstinMasked,
      grossSalesInr: t.grossSalesInr,
      commissionInr: t.commissionInr,
      gstOnCommissionInr: t.gstOnCommissionInr,
      buyerConvenienceGstInr: t.buyerConvenienceGstInr,
      tdsDeductedInr: t.tdsDeductedInr,
    }));
    totals = {
      rowCount: rows.length,
      totalGrossSalesInr: rows.reduce((s, r) => s + Number(r.grossSalesInr || 0), 0),
      totalCommissionInr: rows.reduce((s, r) => s + Number(r.commissionInr || 0), 0),
      totalGstOnCommissionInr: rows.reduce((s, r) => s + Number(r.gstOnCommissionInr || 0), 0),
      totalBuyerConvenienceGstInr: rows.reduce(
        (s, r) => s + Number(r.buyerConvenienceGstInr || 0),
        0
      ),
      totalTdsDeductedInr: rows.reduce((s, r) => s + Number(r.tdsDeductedInr || 0), 0),
    };
  }

  return { definition: def, headers, rows, totals };
}

export async function processExportJob(jobId: string) {
  const job = await prisma.exportJob.findUnique({ where: { jobId } });
  if (!job) return;
  await prisma.exportJob.update({ where: { jobId }, data: { status: 'PROCESSING' } });
  try {
    const dataset = await generateReportDataset({
      reportType: job.reportType as ReportType,
      filters: (job.filters || {}) as ReportFilters,
      columns: job.columns,
      includePii: job.includePii,
    });
    const rendered = renderReportBuffer({
      reportType: job.reportType as ReportType,
      format: job.format as 'csv' | 'xlsx' | 'pdf',
      headers: dataset.headers,
      rows: dataset.rows,
      totals: dataset.totals,
      filters: (job.filters || {}) as ReportFilters,
    });
    await prisma.exportJob.update({
      where: { jobId },
      data: {
        status: 'COMPLETED',
        rowCount: dataset.rows.length,
        totalsJson: dataset.totals as object,
        mimeType: rendered.mimeType,
        fileBase64: rendered.buffer.toString('base64'),
        completedAt: new Date(),
      },
    });

    await prisma.notification
      .create({
        data: {
          userPgId: job.requestedById,
          roleScope: 'ADMIN',
          type: 'EXPORT_READY',
          priority: 'NORMAL',
          title: `Export Ready: ${REPORT_DEFINITIONS[job.reportType as ReportType].label}`,
          message: `${dataset.rows.length} rows exported (${job.format.toUpperCase()}). Link valid for 24 hours.`,
          actionLabel: 'Download Report',
          link: `/admin/reports?tab=jobs&jobId=${encodeURIComponent(job.jobId)}`,
        },
      })
      .catch(() => {});
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Background export job failed';
    await prisma.exportJob.update({
      where: { jobId },
      data: { status: 'FAILED', errorMessage: errMsg },
    });

    await prisma.notification
      .create({
        data: {
          userPgId: job.requestedById,
          roleScope: 'ADMIN',
          type: 'ALERT',
          priority: 'CRITICAL',
          title: `Export Failed: ${job.reportType}`,
          message: errMsg,
          actionLabel: 'View Export Jobs',
          link: '/admin/reports?tab=jobs',
        },
      })
      .catch(() => {});
  }
}

export async function enqueueExportJob(params: {
  req: Request;
  actor: AuthUser;
  reportType: ReportType;
  format: 'csv' | 'xlsx' | 'pdf';
  filters: ReportFilters;
  columns: string[];
  includePii: boolean;
}) {
  const jobId = `EXP_${Date.now()}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const downloadToken = crypto.randomBytes(24).toString('hex');
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const ext = params.format;
  const mime =
    params.format === 'xlsx'
      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : params.format === 'pdf'
        ? 'application/pdf'
        : 'text/csv; charset=utf-8';

  const job = await prisma.exportJob.create({
    data: {
      jobId,
      reportType: params.reportType,
      format: params.format,
      filters: params.filters as object,
      columns: params.columns,
      includePii: params.includePii,
      requestedById: params.actor.id,
      requestedByEmail: params.actor.email,
      status: 'PENDING',
      fileName: `event-ghuru-${params.reportType}-${jobId}.${ext}`,
      mimeType: mime,
      downloadToken,
      expiresAt,
    },
  });

  await writeAuditLog({
    req: params.req,
    actor: params.actor,
    action: params.includePii ? 'EXPORT_JOB_ENQUEUE_UNMASKED_PII' : 'EXPORT_JOB_ENQUEUE',
    targetType: 'EXPORT_JOB',
    targetId: jobId,
    after: { reportType: params.reportType, format: params.format, includePii: params.includePii },
    reason: 'Queued asynchronous admin report export job',
  });

  setImmediate(() => {
    processExportJob(jobId).catch(() => {});
  });

  return withMongoId(job);
}

export function computeNextRunAt(frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY', hourIst: number, from = new Date()): Date {
  const base = new Date(from);
  if (frequency === 'DAILY') base.setUTCDate(base.getUTCDate() + 1);
  else if (frequency === 'WEEKLY') base.setUTCDate(base.getUTCDate() + 7);
  else base.setUTCMonth(base.getUTCMonth() + 1);
  const utcMinutes = hourIst * 60 - 330;
  const normalizedUtcMin = ((utcMinutes % 1440) + 1440) % 1440;
  base.setUTCHours(Math.floor(normalizedUtcMin / 60), normalizedUtcMin % 60, 0, 0);
  return base;
}

export async function runScheduledReportById(
  scheduleId: string,
  options?: {
    customDatasetLoader?: () => Promise<{
      headers: ReportColumnDef[];
      rows: Array<Record<string, unknown>>;
      totals: Record<string, unknown>;
    }>;
    customSender?: (payload: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>;
  }
) {
  const sched = await prisma.scheduledReport.findUnique({ where: { id: scheduleId } });
  if (!sched) throw new Error('Scheduled report not found');

  try {
    const dataset = options?.customDatasetLoader
      ? await options.customDatasetLoader()
      : await generateReportDataset({
          reportType: sched.reportType as ReportType,
          filters: (sched.filters || {}) as ReportFilters,
          columns: sched.columns,
          includePii: false,
        });

    const queue = options?.customDatasetLoader
      ? { items: [] }
      : await getActionRequiredQueue({}).catch(() => ({ items: [] }));

    const pendingApprovals =
      queue.items.find((i: { id: string }) => i.id === 'pending-approvals')?.count ?? 0;
    const pendingRefunds =
      queue.items.find((i: { id: string }) => i.id === 'pending-refunds')?.count ?? 0;

    const combinedTotals = {
      ...dataset.totals,
      pendingApprovals,
      pendingRefunds,
    };

    const rendered = renderReportBuffer({
      reportType: sched.reportType as ReportType,
      format: sched.format as 'csv' | 'xlsx' | 'pdf',
      headers: dataset.headers,
      rows: dataset.rows,
      totals: combinedTotals,
      filters: (sched.filters || {}) as ReportFilters,
    });

    const summaryText = [
      `Event Ghuru Scheduled Report: ${sched.name}`,
      `Frequency: ${sched.frequency} | Generated: ${new Date().toISOString()}`,
      `Rows: ${dataset.rows.length}`,
      ...Object.entries(combinedTotals).map(([k, v]) => `- ${k}: ${String(v)}`),
    ].join('\n');

    const mailResult = await dispatchReportEmail({
      recipients: sched.recipients,
      subject: `[Event Ghuru] ${sched.name} (${sched.frequency})`,
      summaryText,
      attachmentName: `event-ghuru-${sched.reportType}-${Date.now()}.${rendered.extension}`,
      attachmentMime: rendered.mimeType,
      attachmentBase64: rendered.buffer.toString('base64'),
      totals: combinedTotals,
      customSender: options?.customSender,
    });

    const nextRunAt = computeNextRunAt(
      sched.frequency as 'DAILY' | 'WEEKLY' | 'MONTHLY',
      sched.hourIst,
      new Date()
    );

    if (!mailResult.delivered) {
      const updated = await prisma.scheduledReport.update({
        where: { id: sched.id },
        data: {
          lastRunAt: new Date(),
          lastTotalsJson: combinedTotals as object,
          nextRunAt,
          lastStatus: 'FAILED',
          lastError: mailResult.message,
        },
      });

      await prisma.notification
        .create({
          data: {
            roleScope: 'ADMIN',
            type: 'ALERT',
            priority: 'CRITICAL',
            title: `Scheduled Report Failed: ${sched.name}`,
            message: `${mailResult.message}. Exact totals were still computed for review.`,
            actionLabel: 'Check Schedules',
            link: '/admin/reports?tab=schedules',
          },
        })
        .catch(() => {});

      return { ok: false, schedule: withMongoId(updated), totals: combinedTotals, mailResult };
    }

    const updated = await prisma.scheduledReport.update({
      where: { id: sched.id },
      data: {
        lastRunAt: new Date(),
        lastTotalsJson: combinedTotals as object,
        nextRunAt,
        lastStatus: 'SUCCESS',
        lastError: null,
      },
    });

    await prisma.notification
      .create({
        data: {
          roleScope: 'ADMIN',
          type: 'SCHEDULED_REPORT',
          priority: 'NORMAL',
          title: `Scheduled Report Sent: ${sched.name}`,
          message: `Dispatched to ${sched.recipients.join(', ')} (${dataset.rows.length} rows).`,
          actionLabel: 'View Reports',
          link: '/admin/reports?tab=schedules',
        },
      })
      .catch(() => {});

    return { ok: true, schedule: withMongoId(updated), totals: combinedTotals, mailResult };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Scheduled report generation error';
    const updated = await prisma.scheduledReport.update({
      where: { id: sched.id },
      data: { lastRunAt: new Date(), lastStatus: 'FAILED', lastError: errMsg },
    });

    await prisma.notification
      .create({
        data: {
          roleScope: 'ADMIN',
          type: 'ALERT',
          priority: 'CRITICAL',
          title: `Scheduled Report Error: ${sched.name}`,
          message: errMsg,
          actionLabel: 'Inspect Schedules',
          link: '/admin/reports?tab=schedules',
        },
      })
      .catch(() => {});

    return { ok: false, schedule: withMongoId(updated), error: errMsg };
  }
}

export function startScheduledReportsRunner() {
  const intervalMs = 15 * 60 * 1000;
  return setInterval(async () => {
    try {
      const due = await prisma.scheduledReport.findMany({
        where: { enabled: true, nextRunAt: { lte: new Date() } },
        take: 10,
      });
      for (const item of due) {
        await runScheduledReportById(item.id);
      }
    } catch {
      // ignore scheduler tick error when DB is temporarily offline
    }
  }, intervalMs);
}
