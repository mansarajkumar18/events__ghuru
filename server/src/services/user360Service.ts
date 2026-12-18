import { prisma } from '../config/postgres.js';
import { ModerationReportModel } from '../models/mongo/ModerationReport.js';
import { NotificationModel } from '../models/mongo/Notification.js';
import { ReviewModel } from '../models/mongo/Review.js';
import { maskEmail, maskPhone } from '../utils/privacy.js';

export interface UserListFilters {
  q?: string;
  city?: string;
  role?: string;
  status?: string;
  flagged?: string;
  hasBookings?: string;
  repeatBuyer?: string;
  minSpend?: number;
  maxSpend?: number;
  signupFrom?: string;
  signupTo?: string;
  sort?: string;
  page?: number;
  limit?: number;
}

export interface UserRiskFlag {
  code: string;
  severity: 'WARNING' | 'CRITICAL';
  label: string;
  detail: string;
}

export function evaluateUserRiskFlags(params: {
  ordersCount: number;
  refundsCount: number;
  failedPaymentsCount: number;
  sharedPhoneAccounts: number;
  sharedDeviceAccounts: number;
}): UserRiskFlag[] {
  const flags: UserRiskFlag[] = [];
  const refundRate = params.ordersCount > 0 ? (params.refundsCount / params.ordersCount) * 100 : 0;

  if (params.refundsCount >= 2 || refundRate > 25) {
    flags.push({
      code: 'REPEATED_REFUNDS',
      severity: refundRate > 50 ? 'CRITICAL' : 'WARNING',
      label: `Elevated refund activity (${params.refundsCount} refunds, ${refundRate.toFixed(1)}%)`,
      detail: 'Derived from processed/pending Refund rows vs successful bookings.',
    });
  }

  if (params.failedPaymentsCount >= 2) {
    flags.push({
      code: 'FAILED_PAYMENTS_SPIKE',
      severity: params.failedPaymentsCount >= 4 ? 'CRITICAL' : 'WARNING',
      label: `${params.failedPaymentsCount} failed payment attempt(s)`,
      detail: 'Derived from Payment rows with status = FAILED.',
    });
  }

  if (params.sharedPhoneAccounts > 1) {
    flags.push({
      code: 'SHARED_PHONE_ACCOUNTS',
      severity: 'WARNING',
      label: `Phone shared across ${params.sharedPhoneAccounts} accounts`,
      detail: 'Multiple User records share the same normalized phone number.',
    });
  }

  if (params.sharedDeviceAccounts > 1) {
    flags.push({
      code: 'SHARED_DEVICE_ACCOUNTS',
      severity: 'WARNING',
      label: `Device/IP shared across ${params.sharedDeviceAccounts} accounts`,
      detail: 'Multiple distinct userIds observed in UserSession with matching IP + userAgent.',
    });
  }

  return flags;
}

function buildPrismaUserWhere(filters: UserListFilters): Record<string, unknown> {
  const where: Record<string, unknown> = {};
  if (filters.city && filters.city !== 'All') where.city = filters.city;
  if (filters.role && filters.role !== 'All') where.role = filters.role;
  if (filters.status && filters.status !== 'All') where.status = filters.status;
  if (filters.flagged === 'true') where.flaggedForReview = true;
  if (filters.flagged === 'false') where.flaggedForReview = false;
  if (filters.signupFrom || filters.signupTo) {
    const range: Record<string, Date> = {};
    if (filters.signupFrom) range.gte = new Date(filters.signupFrom);
    if (filters.signupTo) range.lte = new Date(filters.signupTo + 'T23:59:59.999Z');
    where.createdAt = range;
  }
  if (filters.q && filters.q.trim()) {
    const q = filters.q.trim();
    where.OR = [
      { id: { contains: q, mode: 'insensitive' } },
      { name: { contains: q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } },
      { phone: { contains: q, mode: 'insensitive' } },
      { city: { contains: q, mode: 'insensitive' } },
    ];
  }
  return where;
}

export async function queryAdminUsers(filters: UserListFilters) {
  const page = Math.max(1, filters.page || 1);
  const limit = Math.min(50, Math.max(1, filters.limit || 15));
  const where = buildPrismaUserWhere(filters);

  const users = await prisma.user.findMany({
    where,
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      status: true,
      city: true,
      ghuruCoins: true,
      signupSource: true,
      emailVerified: true,
      phoneVerified: true,
      marketingOptIn: true,
      suspendedUntil: true,
      flaggedForReview: true,
      createdAt: true,
      bookings: {
        where: { status: { in: ['CONFIRMED', 'REFUNDED'] } },
        select: { id: true, totalInr: true, status: true },
      },
      _count: { select: { bookings: true, refunds: true } },
    },
    orderBy: filters.sort === 'oldest' ? { createdAt: 'asc' } : { createdAt: 'desc' },
  });

  let rows = users.map((u) => {
    const totalSpendInr = u.bookings.reduce((s, b) => s + b.totalInr, 0);
    const successfulOrders = u.bookings.length;
    return {
      id: u.id,
      name: u.name,
      email: maskEmail(u.email),
      phone: maskPhone(u.phone),
      role: u.role,
      status: u.status,
      city: u.city,
      ghuruCoins: u.ghuruCoins,
      signupSource: u.signupSource,
      emailVerified: u.emailVerified,
      phoneVerified: u.phoneVerified,
      marketingOptIn: u.marketingOptIn,
      suspendedUntil: u.suspendedUntil,
      flaggedForReview: u.flaggedForReview,
      createdAt: u.createdAt,
      totalSpendInr,
      successfulOrders,
      repeatBuyer: successfulOrders >= 2,
      _count: u._count,
    };
  });

  if (filters.hasBookings === 'yes') rows = rows.filter((r) => r.successfulOrders > 0);
  if (filters.hasBookings === 'no') rows = rows.filter((r) => r.successfulOrders === 0);
  if (filters.repeatBuyer === 'true') rows = rows.filter((r) => r.repeatBuyer);
  if (filters.minSpend !== undefined && !Number.isNaN(filters.minSpend)) {
    rows = rows.filter((r) => r.totalSpendInr >= filters.minSpend!);
  }
  if (filters.maxSpend !== undefined && !Number.isNaN(filters.maxSpend)) {
    rows = rows.filter((r) => r.totalSpendInr <= filters.maxSpend!);
  }

  if (filters.sort === 'spend_desc') rows.sort((a, b) => b.totalSpendInr - a.totalSpendInr);
  if (filters.sort === 'orders_desc') rows.sort((a, b) => b.successfulOrders - a.successfulOrders);

  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const paged = rows.slice((page - 1) * limit, page * limit);

  return { users: paged, total, page, limit, totalPages };
}

export async function buildMaskedUsersCsv(filters: UserListFilters): Promise<string> {
  const res = await queryAdminUsers({ ...filters, page: 1, limit: 1000 });
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    'User ID,Name,Masked Email,Masked Phone,Role,Status,City,Successful Orders,Total Spend (INR),Ghuru Coins,Repeat Buyer,Flagged,Created At',
  ];
  for (const u of res.users) {
    lines.push(
      [
        esc(u.id),
        esc(u.name),
        esc(u.email),
        esc(u.phone),
        esc(u.role),
        esc(u.status),
        esc(u.city),
        u.successfulOrders,
        u.totalSpendInr,
        u.ghuruCoins,
        u.repeatBuyer ? 'Yes' : 'No',
        u.flaggedForReview ? 'Yes' : 'No',
        esc(u.createdAt.toISOString()),
      ].join(',')
    );
  }
  return lines.join('\r\n');
}

export async function getUser360Profile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      status: true,
      city: true,
      interests: true,
      ghuruCoins: true,
      signupSource: true,
      emailVerified: true,
      phoneVerified: true,
      marketingOptIn: true,
      suspendedUntil: true,
      suspensionReason: true,
      flaggedForReview: true,
      flagReason: true,
      tokenVersion: true,
      createdAt: true,
      updatedAt: true,
      bookings: {
        include: { tickets: true, payments: true, refunds: true },
        orderBy: { createdAt: 'desc' },
      },
      payments: { orderBy: { paidAt: 'desc' } },
      refunds: {
        include: { booking: { select: { bookingCode: true, eventTitle: true } } },
        orderBy: { requestedAt: 'desc' },
      },
      sessions: { orderBy: { createdAt: 'desc' }, take: 20 },
      notes: { orderBy: { createdAt: 'desc' } },
      coinTransactions: { orderBy: { createdAt: 'desc' }, take: 30 },
    },
  });

  if (!user) return null;

  const [reviews, reports, sharedPhoneCount] = await Promise.all([
    ReviewModel.find({ userPgId: userId }).sort({ createdAt: -1 }).lean(),
    ModerationReportModel.find({
      $or: [{ reporterName: user.name }, { targetTitle: { $regex: user.name, $options: 'i' } }],
    })
      .sort({ createdAt: -1 })
      .lean(),
    user.phone
      ? prisma.user.count({ where: { phone: user.phone } })
      : Promise.resolve(1),
  ]);

  let sharedDeviceAccounts = 1;
  if (user.sessions.length > 0 && user.sessions[0].ipAddress && user.sessions[0].userAgent) {
    const distinctUsers = await prisma.userSession.findMany({
      where: {
        ipAddress: user.sessions[0].ipAddress,
        userAgent: user.sessions[0].userAgent,
      },
      distinct: ['userId'],
      select: { userId: true },
    });
    sharedDeviceAccounts = distinctUsers.length;
  }

  const successfulBookings = user.bookings.filter(
    (b) => b.status === 'CONFIRMED' || b.status === 'REFUNDED'
  );
  const totalSpendInr = successfulBookings.reduce((s, b) => s + b.totalInr, 0);
  const ordersCount = successfulBookings.length;
  const refundsCount = user.refunds.length;
  const refundRatePct =
    ordersCount > 0 ? Number(((refundsCount / ordersCount) * 100).toFixed(1)) : 0;
  const failedPaymentsCount = user.payments.filter((p) => p.status === 'FAILED').length;

  const riskFlags = evaluateUserRiskFlags({
    ordersCount,
    refundsCount,
    failedPaymentsCount,
    sharedPhoneAccounts: sharedPhoneCount,
    sharedDeviceAccounts,
  });

  return {
    profile: {
      id: user.id,
      name: user.name,
      email: maskEmail(user.email),
      phone: maskPhone(user.phone),
      role: user.role,
      status: user.status,
      city: user.city,
      interests: user.interests,
      ghuruCoins: user.ghuruCoins,
      signupSource: user.signupSource,
      emailVerified: user.emailVerified,
      phoneVerified: user.phoneVerified,
      marketingOptIn: user.marketingOptIn,
      suspendedUntil: user.suspendedUntil,
      suspensionReason: user.suspensionReason,
      flaggedForReview: user.flaggedForReview,
      flagReason: user.flagReason,
      createdAt: user.createdAt,
    },
    metrics: {
      totalSpendInr,
      ordersCount,
      refundsCount,
      refundRatePct,
      failedPaymentsCount,
      ticketsCount: user.bookings.reduce((s, b) => s + b.tickets.length, 0),
    },
    riskFlags,
    bookings: user.bookings,
    payments: user.payments,
    refunds: user.refunds,
    sessions: user.sessions.map((s) => ({
      ...s,
      ipAddress: s.ipAddress ? s.ipAddress.replace(/\.\d+$/, '.***') : null,
    })),
    notes: user.notes,
    coinTransactions: user.coinTransactions,
    reviews,
    reports,
  };
}

export async function sendConsentedUserCommunication(params: {
  adminUserId?: string;
  adminName: string;
  mode: 'SINGLE' | 'SEGMENT';
  userId?: string;
  filter?: UserListFilters;
  templateKey: string;
  subject: string;
  body: string;
  previewOnly: boolean;
}) {
  let targetUsers: Array<{
    id: string;
    name: string;
    email: string;
    marketingOptIn: boolean;
    status: string;
  }> = [];

  if (params.mode === 'SINGLE' && params.userId) {
    const u = await prisma.user.findUnique({
      where: { id: params.userId },
      select: { id: true, name: true, email: true, marketingOptIn: true, status: true },
    });
    if (u) targetUsers = [u];
  } else {
    const where = buildPrismaUserWhere(params.filter || {});
    targetUsers = await prisma.user.findMany({
      where,
      select: { id: true, name: true, email: true, marketingOptIn: true, status: true },
      take: 500,
    });
  }

  const eligible = targetUsers.filter((u) => u.marketingOptIn && u.status === 'ACTIVE');
  const skippedOptOutCount = targetUsers.length - eligible.length;

  if (params.previewOnly) {
    return {
      previewOnly: true,
      totalMatched: targetUsers.length,
      eligibleCount: eligible.length,
      skippedOptOutCount,
      sampleSubject: params.subject,
      sampleBody: params.body,
    };
  }

  if (eligible.length > 0) {
    await NotificationModel.insertMany(
      eligible.map((u) => ({
        userPgId: u.id,
        roleScope: 'USER',
        type: 'SYSTEM',
        title: params.subject,
        message: params.body,
        actionLabel: 'Open Profile',
        link: '/profile',
      }))
    );
  }

  const log = await prisma.adminCommunicationLog.create({
    data: {
      adminUserId: params.adminUserId ?? null,
      adminName: params.adminName,
      targetScope: params.mode,
      targetUserId: params.userId ?? null,
      filterJson: params.filter ? JSON.parse(JSON.stringify(params.filter)) : undefined,
      templateKey: params.templateKey,
      subject: params.subject,
      body: params.body,
      channel: 'IN_APP',
      recipientCount: eligible.length,
      skippedOptOutCount,
    },
  });

  return {
    previewOnly: false,
    log,
    eligibleCount: eligible.length,
    skippedOptOutCount,
  };
}
