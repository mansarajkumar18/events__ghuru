import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/postgres.js';
import { asJsonArray, asJsonObject, withMongoId, withMongoIds } from '../utils/prismaCompat.js';
import {
  authenticate,
  hasAdminPermission,
  requirePermission,
  requireRole,
  type AuthRequest,
} from '../middleware/auth.js';
import {
  ADMIN_PERMISSIONS,
  ROLE_PERMISSION_PRESETS,
} from '../constants/permissions.js';
import { getEmailProviderStatus } from '../services/emailService.js';
import {
  REPORT_DEFINITIONS,
  computeNextRunAt,
  enqueueExportJob,
  generateReportDataset,
  renderReportBuffer,
  runScheduledReportById,
  type ReportFilters,
  type ReportType,
} from '../services/reportExportService.js';
import {
  checkSystemHealth,
  getHealthHistoryAndIncidents,
} from '../services/healthService.js';
import {
  buildAuditLogsCsv,
  buildOtpAuthUri,
  formatIpLocationHint,
  generateBase32Secret,
  generateRecoveryCodes,
  queryAdminAuditLogs,
  verifyTotpCode,
  type AuditLogFilters,
} from '../services/securityService.js';
import {
  approveAndExecutePayoutBatch,
  createPayoutBatchRun,
  getFinanceLedgerAndTaxReports,
  getOrganizerPayableSummary,
  previewPayoutRun,
} from '../services/payoutService.js';
import { createRazorpayXPayout, isRazorpayXConfigured } from '../services/razorpayService.js';
import {
  buildDashboardCsv,
  getActionRequiredQueue,
  getAdminDashboardKpis,
  getDashboardFilterOptions,
  getDashboardPerformance,
  getLivePulse,
  resolveDateWindow,
  type DashboardQueryFilters,
} from '../services/metricsService.js';
import { writeAuditLog } from '../services/auditLogService.js';
import {
  computeEventDiff,
  computeRiskScore,
  evaluateAutoChecklist,
  inspectEventForApproval,
  type OrganizerHistorySummary,
} from '../services/eventApprovalService.js';
import { maskEmail, maskPhone } from '../utils/privacy.js';
import {
  buildMaskedUsersCsv,
  getUser360Profile,
  queryAdminUsers,
  sendConsentedUserCommunication,
  type UserListFilters,
} from '../services/user360Service.js';
import {
  deriveOverallKycStatus,
  getOrganizer360,
  queryAdminOrganizers,
  renderPrivateDocumentSvg,
  verifyKycDocToken,
  type OrganizerListFilters,
} from '../services/organizerKycService.js';
import {
  buildMaskedPaymentsCsv,
  getFailedPaymentAnalytics,
  getPaymentDetail,
  getReconciliationSummary,
  queryAdminPayments,
  replayStoredWebhookEvent,
  runReconciliationScan,
  syncPaymentFromRazorpay,
  type PaymentListFilters,
} from '../services/paymentMonitoringService.js';
import {
  executeCancelledEventBulkRefund,
  executeRefundDecision,
  getRefundDetail,
  previewCancelledEventBulkRefund,
  queryAdminRefunds,
  syncRefundStatusFromRazorpay,
  type RefundQueueFilters,
} from '../services/refundService.js';
import {
  decideModerationAppeal,
  executeModerationAction,
  getModerationCaseDetail,
  queryModerationQueue,
  recalculateEventRating,
  type ModerationQueueFilters,
} from '../services/moderationService.js';
import {
  buildAnalyticsCsv,
  getComprehensiveAnalytics,
} from '../services/analyticsService.js';
import {
  computeOrderFeeSnapshot,
  getCityOrCategoryImpact,
  getSettingsOverview,
  isHighImpactSettingsChange,
} from '../services/settingsService.js';

const router = Router();
router.use(authenticate, requireRole('ADMIN'));

function parseFilters(query: Record<string, unknown>): DashboardQueryFilters {
  return {
    range: typeof query.range === 'string' ? query.range : '30d',
    from: typeof query.from === 'string' ? query.from : undefined,
    to: typeof query.to === 'string' ? query.to : undefined,
    compare: query.compare === 'false' ? false : true,
    city: typeof query.city === 'string' ? query.city : undefined,
    category: typeof query.category === 'string' ? query.category : undefined,
    organizerId: typeof query.organizerId === 'string' ? query.organizerId : undefined,
    excludeDemo:
      query.excludeDemo === 'true'
        ? true
        : query.excludeDemo === 'false'
          ? false
          : undefined,
  };
}

router.get('/health', requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD), async (_req, res, next) => {
  try {
    const report = await checkSystemHealth();
    res.json(report);
  } catch (err) {
    next(err);
  }
});

router.get(
  '/dashboard/filters',
  requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD),
  async (_req, res, next) => {
    try {
      const options = await getDashboardFilterOptions();
      res.json(options);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/dashboard', requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD), async (req, res, next) => {
  try {
    const filters = parseFilters(req.query as Record<string, unknown>);
    const data = await getAdminDashboardKpis(filters);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get(
  '/dashboard/action-queue',
  requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD),
  async (req, res, next) => {
    try {
      const filters = parseFilters(req.query as Record<string, unknown>);
      const data = await getActionRequiredQueue(filters);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/dashboard/live-pulse',
  requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD),
  async (req, res, next) => {
    try {
      const filters = parseFilters(req.query as Record<string, unknown>);
      const data = await getLivePulse(filters);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/dashboard/radar',
  requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD),
  async (_req, res, next) => {
    try {
      const [alerts, liveEvents, atRiskEvents, openReports] = await Promise.all([
        prisma.savedSearchAlert.findMany({
          orderBy: { createdAt: 'desc' },
          take: 500,
          select: { city: true, category: true, mood: true, queryText: true, maxPriceInr: true },
        }),
        prisma.event.findMany({
          where: { status: 'LIVE', isDemo: false },
          select: { id: true, city: true, category: true },
        }),
        prisma.event.findMany({
          where: {
            isDemo: false,
            OR: [{ status: 'FLAGGED' }, { status: 'PENDING_APPROVAL' }, { organizerVerified: false, status: 'LIVE' }],
          },
          orderBy: { updatedAt: 'desc' },
          take: 8,
          select: {
            id: true,
            title: true,
            city: true,
            category: true,
            status: true,
            organizerName: true,
            organizerVerified: true,
            minPriceInr: true,
          },
        }),
        prisma.moderationReport.findMany({
          where: { status: 'OPEN' },
          orderBy: { createdAt: 'desc' },
          take: 100,
          select: { id: true, targetType: true, severity: true, city: true },
        }),
      ]);

      // Group real demand alerts by city + category/mood/query
      const demandMap = new Map<string, { city: string; topic: string; count: number; maxBudget: number | null }>();
      for (const a of alerts) {
        const topic = a.category || a.mood || (a.queryText ? a.queryText.trim() : 'All Events');
        const key = `${a.city}::${topic}`.toLowerCase();
        const prev = demandMap.get(key);
        if (prev) {
          prev.count += 1;
          if (a.maxPriceInr && (!prev.maxBudget || a.maxPriceInr < prev.maxBudget)) {
            prev.maxBudget = a.maxPriceInr;
          }
        } else {
          demandMap.set(key, { city: a.city, topic, count: 1, maxBudget: a.maxPriceInr ?? null });
        }
      }

      const citySupply = new Map<string, number>();
      const categorySupply = new Map<string, number>();
      for (const e of liveEvents) {
        citySupply.set(e.city, (citySupply.get(e.city) || 0) + 1);
        categorySupply.set(e.category, (categorySupply.get(e.category) || 0) + 1);
      }

      const demandGaps = Array.from(demandMap.values())
        .map((d) => ({
          ...d,
          liveSupply:
            d.city === 'All'
              ? liveEvents.length
              : liveEvents.filter(
                  (e) =>
                    e.city.toLowerCase() === d.city.toLowerCase() &&
                    (d.topic === 'All Events' || e.category.toLowerCase() === d.topic.toLowerCase()),
                ).length,
        }))
        .sort((a, b) => b.count - a.count || a.liveSupply - b.liveSupply)
        .slice(0, 6);

      const supplyBreakdown = Array.from(citySupply.entries())
        .map(([city, liveCount]) => ({ city, liveCount }))
        .sort((a, b) => a.liveCount - b.liveCount)
        .slice(0, 6);

      const riskFlags = atRiskEvents.map((e) => ({
        id: e.id,
        title: e.title,
        city: e.city,
        organizerName: e.organizerName,
        status: e.status,
        reason:
          e.status === 'FLAGGED'
            ? 'Flagged for moderation'
            : e.status === 'PENDING_APPROVAL'
              ? 'Waiting approval'
              : 'Live without verified KYC',
        href: e.status === 'FLAGGED' ? '/admin/moderation' : '/admin/approvals',
      }));

      res.json({
        generatedAt: new Date().toISOString(),
        totals: {
          savedAlerts: alerts.length,
          liveEvents: liveEvents.length,
          openReports: openReports.length,
          highSeverityReports: openReports.filter((r) => r.severity === 'HIGH' || r.severity === 'CRITICAL').length,
          atRiskEvents: riskFlags.length,
          lowSupplyCities: supplyBreakdown.filter((c) => c.liveCount <= 2).length,
        },
        demandGaps,
        supplyBreakdown,
        riskFlags,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/dashboard/performance',
  requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD),
  async (req, res, next) => {
    try {
      const filters = parseFilters(req.query as Record<string, unknown>);
      const data = await getDashboardPerformance(filters);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/dashboard/export',
  requirePermission(ADMIN_PERMISSIONS.EXPORT_REPORTS),
  async (req: AuthRequest, res, next) => {
    try {
      const filters = parseFilters(req.query as Record<string, unknown>);
      const csv = await buildDashboardCsv(filters);

      await writeAuditLog({
        req,
        actor: req.user,
        action: 'EXPORT_DASHBOARD_CSV',
        targetType: 'REPORT',
        targetId: 'dashboard',
        after: { filters },
        reason: 'Admin dashboard CSV snapshot export',
      });

      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="event-ghuru-dashboard-${stamp}.csv"`
      );
      res.send(csv);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/notifications', requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD), async (_req, res, next) => {
  try {
    const [rawNotifications, health] = await Promise.all([
      prisma.notification.findMany({
        where: { roleScope: 'ADMIN' },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      checkSystemHealth().catch(() => null),
    ]);
    res.json({
      notifications: withMongoIds(rawNotifications),
      anomalies: health?.anomalies ?? [],
    });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/notifications/:id/read',
  requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD),
  async (req, res, next) => {
    try {
      await prisma.notification.updateMany({
        where: { id: String(req.params.id), roleScope: 'ADMIN' },
        data: { read: true },
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/approvals', requirePermission(ADMIN_PERMISSIONS.APPROVE_EVENTS), async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'PENDING_APPROVAL';
    const city = typeof req.query.city === 'string' ? req.query.city : '';
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const organizerId = typeof req.query.organizerId === 'string' ? req.query.organizerId : '';
    const riskLevel = typeof req.query.riskLevel === 'string' ? req.query.riskLevel : '';
    const submittedFrom = typeof req.query.submittedFrom === 'string' ? req.query.submittedFrom : '';
    const submittedTo = typeof req.query.submittedTo === 'string' ? req.query.submittedTo : '';
    const eventFrom = typeof req.query.eventFrom === 'string' ? req.query.eventFrom : '';
    const eventTo = typeof req.query.eventTo === 'string' ? req.query.eventTo : '';
    const sortParam = typeof req.query.sort === 'string' ? req.query.sort : 'oldest';
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 15));

    const eventWhere: Prisma.EventWhereInput = {};
    if (statusFilter && statusFilter !== 'ALL') {
      eventWhere.status = statusFilter;
    } else {
      eventWhere.status = {
        in: ['PENDING_APPROVAL', 'CHANGES_REQUESTED', 'SCHEDULED', 'LIVE', 'REJECTED'],
      };
    }
    if (city && city !== 'All') eventWhere.city = city;
    if (category && category !== 'All') eventWhere.category = category;
    if (organizerId && organizerId !== 'All') eventWhere.organizerPgId = organizerId;
    if (q) {
      eventWhere.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { venueName: { contains: q, mode: 'insensitive' } },
        { organizerName: { contains: q, mode: 'insensitive' } },
        { city: { contains: q, mode: 'insensitive' } },
      ];
    }
    if (submittedFrom || submittedTo) {
      const range: Prisma.DateTimeFilter = {};
      if (submittedFrom) range.gte = new Date(submittedFrom);
      if (submittedTo) range.lte = new Date(submittedTo + 'T23:59:59.999Z');
      eventWhere.submittedAt = range;
    }
    if (eventFrom || eventTo) {
      const range: Prisma.DateTimeNullableFilter = {};
      if (eventFrom) range.gte = new Date(eventFrom);
      if (eventTo) range.lte = new Date(eventTo + 'T23:59:59.999Z');
      eventWhere.startAt = range;
    }

    const orderBy: Prisma.EventOrderByWithRelationInput[] =
      sortParam === 'newest'
        ? [{ submittedAt: 'desc' }, { createdAt: 'desc' }]
        : sortParam === 'event_date'
          ? [{ startAt: 'asc' }, { createdAt: 'asc' }]
          : [{ submittedAt: 'asc' }, { createdAt: 'asc' }];

    const [rawEventRows, cfg, orgProfiles, countRows] = await Promise.all([
      prisma.event.findMany({ where: eventWhere, orderBy }),
      prisma.platformConfig.findUnique({ where: { key: 'default' } }),
      prisma.organizerProfile.findMany({ select: { userId: true, brandName: true, kycStatus: true, gstin: true, pan: true } }),
      prisma.event.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);

    const rawEvents = rawEventRows.map((row) => ({
      ...withMongoId(row),
      subtitle: row.subtitle ?? undefined,
      address: row.address ?? undefined,
      lat: row.lat ?? undefined,
      lng: row.lng ?? undefined,
      coverImage: row.coverImage ?? undefined,
      galleryImages: asJsonArray<string>(row.galleryImages),
      dateDisplay: row.dateDisplay ?? undefined,
      refundPolicy: row.refundPolicy ?? undefined,
      termsAndConditions: row.termsAndConditions ?? undefined,
      highlights: asJsonArray<string>(row.highlights),
      ticketTiers: asJsonArray<{
        tierId?: string;
        name: string;
        priceInr: number;
        capacity: number;
        sold?: number;
      }>(row.ticketTiers),
    }));

    const orgByUser = new Map(orgProfiles.map((o) => [o.userId, o]));
    const platformConfig = {
      commissionPercent: cfg?.commissionPercent ?? 8.0,
      convenienceFeePercent: cfg?.convenienceFeePercent ?? 6.5,
      gstPercent: cfg?.gstPercent ?? 18.0,
    };

    const nowMs = Date.now();
    let enriched = rawEvents.map((ev) => {
      const org = orgByUser.get(ev.organizerPgId);
      const summary: OrganizerHistorySummary = {
        kycStatus: org?.kycStatus ?? 'NONE',
        brandName: org?.brandName ?? ev.organizerName,
        gstinPresent: Boolean(org?.gstin),
        panPresent: Boolean(org?.pan),
        pastEventsCount: 1,
        liveEventsCount: 1,
        avgRating: ev.ratingAvg ?? null,
        totalBookings: 0,
        refundsCount: 0,
        refundRatePct: 0,
        openReportsCount: 0,
      };
      const checklist = evaluateAutoChecklist({
        event: ev,
        organizer: summary,
        duplicateMatches: [],
        platformConfig,
        openImageReports: 0,
      });
      const risk = computeRiskScore({
        event: ev,
        organizer: summary,
        checklist,
        duplicateCount: 0,
      });
      const refDate = ev.submittedAt || (ev as { createdAt?: Date }).createdAt;
      const ageHours = refDate ? Math.max(0, Math.round((nowMs - new Date(refDate).getTime()) / 3600000)) : 0;
      const slaSeverity = ageHours >= 24 ? 'CRITICAL' : ageHours >= 4 ? 'AGEING' : 'NORMAL';
      const passedCount = checklist.filter((c) => c.passed).length;

      return {
        ...ev,
        ageHours,
        slaSeverity,
        risk,
        checklistSummary: { passedCount, totalCount: checklist.length },
        hasDiff: Boolean(ev.previousSnapshot),
      };
    });

    if (riskLevel && ['LOW', 'MEDIUM', 'HIGH'].includes(riskLevel)) {
      enriched = enriched.filter((e) => e.risk.level === riskLevel);
    }
    if (sortParam === 'risk_desc') {
      enriched.sort((a, b) => b.risk.score - a.risk.score);
    }

    const total = enriched.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const paged = enriched.slice((page - 1) * limit, page * limit);

    const counts: Record<string, number> = {
      PENDING_APPROVAL: 0,
      CHANGES_REQUESTED: 0,
      SCHEDULED: 0,
      LIVE: 0,
      REJECTED: 0,
      ALL: 0,
    };
    for (const c of countRows) {
      if (typeof c.status === 'string' && c.status in counts) {
        counts[c.status] = c._count._all;
        counts.ALL += c._count._all;
      }
    }

    res.json({ events: paged, total, page, limit, totalPages, counts });
  } catch (err) {
    next(err);
  }
});

router.get(
  '/approvals/:eventId',
  requirePermission(ADMIN_PERMISSIONS.APPROVE_EVENTS),
  async (req, res, next) => {
    try {
      const eventId = String(req.params.eventId);
      const inspection = await inspectEventForApproval(eventId);
      if (!inspection) {
        res.status(404).json({ error: 'Event not found' });
        return;
      }
      res.json({
        ...inspection,
        organizer: {
          ...inspection.organizer,
          contactEmail: maskEmail(inspection.organizer.contactEmail),
          contactPhone: maskPhone(inspection.organizer.contactPhone),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/approvals/bulk-decision',
  requirePermission(ADMIN_PERMISSIONS.APPROVE_EVENTS),
  async (req: AuthRequest, res, next) => {
    try {
      const { eventIds, decision, reason } = req.body;
      if (!Array.isArray(eventIds) || eventIds.length === 0) {
        res.status(400).json({ error: 'eventIds array is required' });
        return;
      }
      if (!['APPROVE', 'REJECT'].includes(String(decision))) {
        res.status(400).json({ error: 'Bulk decision supports APPROVE or REJECT' });
        return;
      }
      if (decision === 'REJECT' && (!reason || !String(reason).trim())) {
        res.status(400).json({ error: 'A rejection reason is required' });
        return;
      }

      const results: Array<{ eventId: string; ok: boolean; error?: string }> = [];
      for (const id of eventIds.map(String)) {
        const insp = await inspectEventForApproval(id);
        if (!insp) {
          results.push({ eventId: id, ok: false, error: 'Not found' });
          continue;
        }
        if (decision === 'APPROVE' && insp.event.status === 'LIVE') {
          results.push({ eventId: id, ok: false, error: 'Already LIVE' });
          continue;
        }
        if (
          decision === 'APPROVE' &&
          insp.risk.requiresSeniorPermission &&
          !hasAdminPermission(req.user, ADMIN_PERMISSIONS.APPROVE_HIGH_RISK_EVENTS)
        ) {
          results.push({
            eventId: id,
            ok: false,
            error: 'High-risk event requires senior APPROVE_HIGH_RISK_EVENTS permission',
          });
          continue;
        }

        const nextStatus = decision === 'APPROVE' ? 'LIVE' : 'REJECTED';
        const bulkUpd = await prisma.event.updateMany({
          where: { id, status: insp.event.status },
          data: {
            status: nextStatus,
            approvalNotes: reason || '',
            reviewedBy: req.user?.email || null,
            reviewedAt: new Date(),
            ...(nextStatus === 'LIVE'
              ? {
                  previousSnapshot: Prisma.DbNull,
                  requestedChangesChecklist: [] as Prisma.InputJsonValue,
                }
              : {}),
          },
        });
        if (bulkUpd.count === 0) {
          results.push({ eventId: id, ok: false, error: 'Concurrent state change' });
          continue;
        }
        const updated = await prisma.event.findUnique({ where: { id } });
        if (!updated) {
          results.push({ eventId: id, ok: false, error: 'Not found after update' });
          continue;
        }

        await writeAuditLog({
          req,
          actor: req.user,
          action: decision === 'APPROVE' ? 'EVENT_BULK_APPROVE' : 'EVENT_BULK_REJECT',
          targetType: 'EVENT',
          targetId: id,
          before: { status: insp.event.status },
          after: { status: nextStatus, riskScore: insp.risk.score },
          reason: reason || null,
        });

        await prisma.notification.create({
          data: {
            userPgId: updated.organizerPgId,
            roleScope: 'ORGANIZER',
            type: 'SYSTEM',
            title: `Event ${nextStatus === 'LIVE' ? 'Approved' : 'Rejected'}: ${updated.title}`,
            message: reason || (nextStatus === 'LIVE' ? 'Your event is now live on Event Ghuru!' : 'See organizer notes.'),
            actionLabel: 'Open Studio',
            link: '/organizer/dashboard',
          },
        });

        results.push({ eventId: id, ok: true });
      }

      res.json({ results });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/approvals/:eventId/decision',
  requirePermission(ADMIN_PERMISSIONS.APPROVE_EVENTS),
  async (req: AuthRequest, res, next) => {
    try {
      const eventId = String(req.params.eventId);
      const {
        decision,
        notes,
        reason,
        internalNote,
        publishAt,
        featured,
        requestedChangesChecklist,
      } = req.body;

      const finalReason = String(reason ?? notes ?? '').trim();
      const actionType =
        decision === 'APPROVE'
          ? 'APPROVE'
          : decision === 'REQUEST_CHANGES'
            ? 'REQUEST_CHANGES'
            : 'REJECT';

      if ((actionType === 'REJECT' || actionType === 'REQUEST_CHANGES') && !finalReason) {
        res.status(400).json({ error: `A reason is required when choosing ${actionType}` });
        return;
      }

      const inspection = await inspectEventForApproval(eventId);
      if (!inspection) {
        res.status(404).json({ error: 'Event not found' });
        return;
      }

      const existing = inspection.event;

      // Double-submit / duplicate approval guard
      if (actionType === 'APPROVE' && existing.status === 'LIVE') {
        res.status(409).json({ error: 'Event is already LIVE (duplicate approval blocked)' });
        return;
      }

      // Phase 4 server-side rule: unverified organizers cannot go live with paid events; suspended organizers cannot be approved
      if (actionType === 'APPROVE') {
        const orgProfile = await prisma.organizerProfile.findUnique({
          where: { userId: existing.organizerPgId },
          select: { status: true, kycStatus: true },
        });
        if (orgProfile?.status === 'SUSPENDED') {
          res.status(403).json({
            error: 'Cannot approve events for a suspended organizer account.',
          });
          return;
        }
        if (
          Number(existing.minPriceInr || 0) > 0 &&
          orgProfile?.kycStatus !== 'VERIFIED'
        ) {
          res.status(403).json({
            error:
              'Unverified organizers cannot publish paid events. Verify organizer KYC first (₹0 free community events allowed).',
          });
          return;
        }
      }

      // Senior permission check for High-Risk events
      if (
        actionType === 'APPROVE' &&
        inspection.risk.requiresSeniorPermission &&
        !hasAdminPermission(req.user, ADMIN_PERMISSIONS.APPROVE_HIGH_RISK_EVENTS)
      ) {
        res.status(403).json({
          error:
            'High-risk event requires senior APPROVE_HIGH_RISK_EVENTS permission to approve',
        });
        return;
      }

      let nextStatus: string = 'REJECTED';
      let parsedPublishAt: Date | null = null;
      if (actionType === 'APPROVE') {
        if (publishAt) {
          const dt = new Date(publishAt);
          if (!Number.isNaN(dt.getTime()) && dt.getTime() > Date.now()) {
            nextStatus = 'SCHEDULED';
            parsedPublishAt = dt;
          } else {
            nextStatus = 'LIVE';
          }
        } else {
          nextStatus = 'LIVE';
        }
      } else if (actionType === 'REQUEST_CHANGES') {
        nextStatus = 'CHANGES_REQUESTED';
      } else {
        nextStatus = 'REJECTED';
      }

      const checklistPayload = Array.isArray(requestedChangesChecklist)
        ? requestedChangesChecklist
        : [];

      const updateData: Prisma.EventUpdateManyMutationInput = {
        status: nextStatus,
        approvalNotes: finalReason,
        reviewedBy: req.user?.email || null,
        reviewedAt: new Date(),
        publishAt: parsedPublishAt,
      };
      if (typeof featured === 'boolean') {
        updateData.featured = featured;
      }
      if (actionType === 'REQUEST_CHANGES') {
        updateData.requestedChangesChecklist = checklistPayload as Prisma.InputJsonValue;
        updateData.previousSnapshot = {
          title: existing.title,
          subtitle: existing.subtitle ?? null,
          category: existing.category,
          city: existing.city,
          venueName: existing.venueName,
          address: existing.address ?? null,
          dateDisplay: existing.dateDisplay ?? null,
          minPriceInr: existing.minPriceInr ?? 0,
          refundPolicy: existing.refundPolicy ?? null,
          coverImage: existing.coverImage ?? null,
          ticketTiers: existing.ticketTiers ?? [],
        } as Prisma.InputJsonValue;
      } else if (actionType === 'APPROVE') {
        updateData.requestedChangesChecklist = [] as Prisma.InputJsonValue;
        updateData.previousSnapshot = Prisma.DbNull;
      }

      if (internalNote && String(internalNote).trim()) {
        const existingInternalNotes = asJsonArray<Record<string, unknown>>(
          (existing as { internalNotes?: unknown }).internalNotes
        );
        updateData.internalNotes = [
          ...existingInternalNotes,
          {
            authorName: req.user?.name || 'Admin',
            note: String(internalNote).trim(),
            createdAt: new Date().toISOString(),
          },
        ] as Prisma.InputJsonValue;
      }

      const updResult = await prisma.event.updateMany({
        where: { id: eventId, status: existing.status },
        data: updateData,
      });

      if (updResult.count === 0) {
        res.status(409).json({
          error: 'Event status changed concurrently; please refresh and inspect again',
        });
        return;
      }

      const rawUpdatedEvent = await prisma.event.findUnique({ where: { id: eventId } });
      if (!rawUpdatedEvent) {
        res.status(404).json({ error: 'Event not found' });
        return;
      }
      const event = withMongoId(rawUpdatedEvent);

      await writeAuditLog({
        req,
        actor: req.user,
        action:
          actionType === 'APPROVE'
            ? 'EVENT_APPROVE'
            : actionType === 'REQUEST_CHANGES'
              ? 'EVENT_REQUEST_CHANGES'
              : 'EVENT_REJECT',
        targetType: 'EVENT',
        targetId: String(event._id),
        before: {
          status: existing.status,
          featured: existing.featured,
          approvalNotes: existing.approvalNotes,
        },
        after: {
          status: event.status,
          featured: event.featured,
          publishAt: event.publishAt,
          riskScore: inspection.risk.score,
          approvalNotes: event.approvalNotes,
        },
        reason: finalReason || null,
      });

      const notifTitle =
        nextStatus === 'LIVE'
          ? `Event Approved: ${event.title}`
          : nextStatus === 'SCHEDULED'
            ? `Event Approved (Scheduled): ${event.title}`
            : nextStatus === 'CHANGES_REQUESTED'
              ? `Changes Requested: ${event.title}`
              : `Event Rejected: ${event.title}`;

      const checklistSummary =
        checklistPayload.length > 0
          ? ` Checklist: ${checklistPayload.map((c: { item?: string }) => c.item).filter(Boolean).join('; ')}`
          : '';

      // Note: internalNote is NEVER included in organizer notification!
      await prisma.notification.create({
        data: {
          userPgId: event.organizerPgId,
          roleScope: 'ORGANIZER',
          type: 'SYSTEM',
          title: notifTitle,
          message:
            (finalReason ||
              (nextStatus === 'LIVE'
                ? 'Your event is now live on Event Ghuru!'
                : 'Please review your event submission.')) + checklistSummary,
          actionLabel: 'Open Studio',
          link: '/organizer/dashboard',
        },
      });

      res.json({
        event,
        diff: computeEventDiff(
          existing.previousSnapshot as Record<string, unknown> | null,
          {
            ...event,
            subtitle: event.subtitle ?? undefined,
            address: event.address ?? undefined,
            dateDisplay: event.dateDisplay ?? undefined,
            refundPolicy: event.refundPolicy ?? undefined,
            coverImage: event.coverImage ?? undefined,
            ticketTiers: asJsonArray<{
              tierId?: string;
              name: string;
              priceInr: number;
              capacity: number;
              sold?: number;
            }>(event.ticketTiers),
          }
        ),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/moderation', requirePermission(ADMIN_PERMISSIONS.MODERATE_CONTENT), async (req, res, next) => {
  try {
    const q = req.query as Record<string, unknown>;
    const filters: ModerationQueueFilters = {
      q: typeof q.q === 'string' ? q.q : undefined,
      targetType: typeof q.targetType === 'string' ? q.targetType : undefined,
      severity: typeof q.severity === 'string' ? q.severity : undefined,
      status: typeof q.status === 'string' ? q.status : undefined,
      city: typeof q.city === 'string' ? q.city : undefined,
      category: typeof q.category === 'string' ? q.category : undefined,
      minAgeHours:
        q.minAgeHours !== undefined && q.minAgeHours !== '' ? Number(q.minAgeHours) : undefined,
      sort: typeof q.sort === 'string' ? q.sort : 'oldest',
      page: q.page ? Number(q.page) : 1,
      limit: q.limit ? Number(q.limit) : 20,
    };
    const result = await queryModerationQueue(filters);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get(
  '/moderation/:reportId',
  requirePermission(ADMIN_PERMISSIONS.MODERATE_CONTENT),
  async (req, res, next) => {
    try {
      const reportId = String(req.params.reportId);
      const detail = await getModerationCaseDetail(reportId);
      if (!detail) {
        res.status(404).json({ error: 'Moderation report not found' });
        return;
      }
      res.json(detail);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/moderation/:reportId/action',
  requirePermission(ADMIN_PERMISSIONS.MODERATE_CONTENT),
  async (req: AuthRequest, res, next) => {
    try {
      const reportId = String(req.params.reportId);
      const { action, reason, hideOrganizerReply } = req.body;
      const validActions = [
        'DISMISS',
        'APPROVE_CONTENT',
        'HIDE_REVIEW',
        'RESTORE_REVIEW',
        'UNPUBLISH_EVENT',
        'RESTORE_EVENT',
        'REMOVE_IMAGE',
        'WARN',
        'ISSUE_STRIKE',
        'SUSPEND',
        'ESCALATE',
      ];
      if (!action || !validActions.includes(String(action))) {
        res.status(400).json({ error: 'Invalid moderation action' });
        return;
      }
      const outcome = await executeModerationAction({
        req,
        actor: req.user!,
        reportId,
        action: String(action) as
          | 'DISMISS'
          | 'APPROVE_CONTENT'
          | 'HIDE_REVIEW'
          | 'RESTORE_REVIEW'
          | 'UNPUBLISH_EVENT'
          | 'RESTORE_EVENT'
          | 'REMOVE_IMAGE'
          | 'WARN'
          | 'ISSUE_STRIKE'
          | 'SUSPEND'
          | 'ESCALATE',
        reason: reason ? String(reason) : '',
        hideOrganizerReply:
          typeof hideOrganizerReply === 'boolean' ? hideOrganizerReply : undefined,
      });
      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/moderation/:reportId/appeal-decision',
  requirePermission(ADMIN_PERMISSIONS.MODERATE_CONTENT),
  async (req: AuthRequest, res, next) => {
    try {
      const reportId = String(req.params.reportId);
      const { decision, reason } = req.body;
      if (!['APPROVE_RESTORE', 'REJECT_APPEAL'].includes(String(decision))) {
        res.status(400).json({ error: 'Decision must be APPROVE_RESTORE or REJECT_APPEAL' });
        return;
      }
      const outcome = await decideModerationAppeal({
        req,
        actor: req.user!,
        reportId,
        decision: decision as 'APPROVE_RESTORE' | 'REJECT_APPEAL',
        reason: reason ? String(reason) : '',
      });
      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/reviews/:reviewId/moderate',
  requirePermission(ADMIN_PERMISSIONS.MODERATE_CONTENT),
  async (req: AuthRequest, res, next) => {
    try {
      const reviewId = String(req.params.reviewId);
      const { action, reason, hideOrganizerReply } = req.body;
      if (!['HIDE', 'RESTORE', 'TOGGLE_REPLY'].includes(String(action))) {
        res.status(400).json({ error: 'action must be HIDE, RESTORE, or TOGGLE_REPLY' });
        return;
      }
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'A moderation reason is required' });
        return;
      }
      const revExisting = await prisma.review.findUnique({ where: { id: reviewId } });
      if (!revExisting) {
        res.status(404).json({ error: 'Review not found' });
        return;
      }
      const before = {
        moderationStatus: revExisting.moderationStatus,
        organizerReplyHidden: revExisting.organizerReplyHidden,
      };
      let nextModStatus = revExisting.moderationStatus;
      let nextReplyHidden = revExisting.organizerReplyHidden;
      if (action === 'HIDE') nextModStatus = 'REMOVED';
      else if (action === 'RESTORE') {
        nextModStatus = 'PUBLISHED';
        nextReplyHidden = false;
      } else if (action === 'TOGGLE_REPLY') {
        nextReplyHidden =
          typeof hideOrganizerReply === 'boolean' ? hideOrganizerReply : !revExisting.organizerReplyHidden;
      }
      const rev = withMongoId(
        await prisma.review.update({
          where: { id: reviewId },
          data: {
            moderationStatus: nextModStatus,
            organizerReplyHidden: nextReplyHidden,
            moderatedBy: req.user?.name || 'Admin',
            moderatedAt: new Date(),
            moderationNote: String(reason).trim(),
          },
        })
      );

      const ratingStats = await recalculateEventRating(rev.eventId);

      await writeAuditLog({
        req,
        actor: req.user,
        action: `REVIEW_${action}`,
        targetType: 'REVIEW',
        targetId: reviewId,
        before,
        after: {
          moderationStatus: rev.moderationStatus,
          organizerReplyHidden: rev.organizerReplyHidden,
          ...ratingStats,
        },
        reason: String(reason).trim(),
      });

      res.json({ review: rev, ...ratingStats });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/moderation/:reportId/resolve',
  requirePermission(ADMIN_PERMISSIONS.MODERATE_CONTENT),
  async (req: AuthRequest, res, next) => {
    try {
      const reportId = String(req.params.reportId);
      const { status, resolutionNote } = req.body;
      const existing = await prisma.moderationReport.findUnique({ where: { id: reportId } });
      const report = existing
        ? withMongoId(
            await prisma.moderationReport.update({
              where: { id: reportId },
              data: {
                status: status === 'DISMISSED' ? 'DISMISSED' : 'RESOLVED',
                resolutionNote: resolutionNote || 'Reviewed by Trust & Safety',
                resolvedByName: req.user?.name || 'Admin',
                resolvedAt: new Date(),
              },
            })
          )
        : null;

      if (report) {
        await writeAuditLog({
          req,
          actor: req.user,
          action: report.status === 'DISMISSED' ? 'MODERATION_DISMISS' : 'MODERATION_RESOLVE',
          targetType: 'MODERATION_REPORT',
          targetId: reportId,
          before: existing ? { status: existing.status } : undefined,
          after: { status: report.status, resolutionNote: report.resolutionNote },
          reason: resolutionNote || null,
        });
      }

      res.json({ report });
    } catch (err) {
      next(err);
    }
  }
);

function parseUserListFilters(q: Record<string, unknown>): UserListFilters {
  return {
    q: typeof q.q === 'string' ? q.q : undefined,
    city: typeof q.city === 'string' ? q.city : undefined,
    role: typeof q.role === 'string' ? q.role : undefined,
    status: typeof q.status === 'string' ? q.status : undefined,
    flagged: typeof q.flagged === 'string' ? q.flagged : undefined,
    hasBookings: typeof q.hasBookings === 'string' ? q.hasBookings : undefined,
    repeatBuyer: typeof q.repeatBuyer === 'string' ? q.repeatBuyer : undefined,
    minSpend: q.minSpend ? Number(q.minSpend) : undefined,
    maxSpend: q.maxSpend ? Number(q.maxSpend) : undefined,
    signupFrom: typeof q.signupFrom === 'string' ? q.signupFrom : undefined,
    signupTo: typeof q.signupTo === 'string' ? q.signupTo : undefined,
    sort: typeof q.sort === 'string' ? q.sort : 'newest',
    page: q.page ? Number(q.page) : 1,
    limit: q.limit ? Number(q.limit) : 15,
  };
}

router.get('/users', requirePermission(ADMIN_PERMISSIONS.MANAGE_USERS), async (req, res, next) => {
  try {
    const filters = parseUserListFilters(req.query as Record<string, unknown>);
    const result = await queryAdminUsers(filters);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get(
  '/users/saved-views',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_USERS),
  async (req: AuthRequest, res, next) => {
    try {
      const views = await prisma.savedAdminFilter.findMany({
        where: { adminUserId: req.user!.id, scope: 'USERS' },
        orderBy: { createdAt: 'desc' },
      });
      res.json({ views });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/users/saved-views',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_USERS),
  async (req: AuthRequest, res, next) => {
    try {
      const { name, queryJson } = req.body;
      if (!name || !String(name).trim()) {
        res.status(400).json({ error: 'Filter view name is required' });
        return;
      }
      const view = await prisma.savedAdminFilter.create({
        data: {
          adminUserId: req.user!.id,
          scope: 'USERS',
          name: String(name).trim(),
          queryJson: queryJson ?? {},
        },
      });
      res.status(201).json({ view });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/users/saved-views/:id',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_USERS),
  async (req: AuthRequest, res, next) => {
    try {
      await prisma.savedAdminFilter.deleteMany({
        where: { id: String(req.params.id), adminUserId: req.user!.id },
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/users/export',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_USERS, ADMIN_PERMISSIONS.EXPORT_REPORTS),
  async (req: AuthRequest, res, next) => {
    try {
      const filters = parseUserListFilters(req.query as Record<string, unknown>);
      const csv = await buildMaskedUsersCsv(filters);

      await writeAuditLog({
        req,
        actor: req.user,
        action: 'EXPORT_USERS_CSV',
        targetType: 'USER',
        targetId: 'list',
        after: { filters, masked: true },
        reason: 'Admin user list CSV export (masked PII)',
      });

      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="event-ghuru-users-${stamp}.csv"`);
      res.send(csv);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/users/communications',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_USERS),
  async (_req, res, next) => {
    try {
      const logs = await prisma.adminCommunicationLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 25,
      });
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/users/communicate',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_USERS),
  async (req: AuthRequest, res, next) => {
    try {
      const { mode, userId, filter, templateKey, subject, body, previewOnly } = req.body;
      if (!subject || !body) {
        res.status(400).json({ error: 'Subject and message body are required' });
        return;
      }
      const result = await sendConsentedUserCommunication({
        adminUserId: req.user?.id,
        adminName: req.user?.name || 'Admin',
        mode: mode === 'SEGMENT' ? 'SEGMENT' : 'SINGLE',
        userId: userId ? String(userId) : undefined,
        filter,
        templateKey: templateKey || 'CUSTOM_SUPPORT',
        subject: String(subject).trim(),
        body: String(body).trim(),
        previewOnly: Boolean(previewOnly),
      });

      if (!previewOnly) {
        await writeAuditLog({
          req,
          actor: req.user,
          action: 'USER_COMMUNICATION_SENT',
          targetType: 'USER',
          targetId: userId || 'SEGMENT',
          after: {
            mode,
            templateKey,
            recipientCount: result.eligibleCount,
            skippedOptOutCount: result.skippedOptOutCount,
          },
          reason: String(subject).trim(),
        });
      }

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/users/:userId',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_USERS),
  async (req, res, next) => {
    try {
      const data = await getUser360Profile(String(req.params.userId));
      if (!data) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/users/:userId/reveal-pii',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_USERS, ADMIN_PERMISSIONS.REVEAL_PII),
  async (req: AuthRequest, res, next) => {
    try {
      const userId = String(req.params.userId);
      const { reason } = req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'A reason is required to reveal customer PII' });
        return;
      }
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, phone: true },
      });
      if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      await writeAuditLog({
        req,
        actor: req.user,
        action: 'USER_PII_REVEAL',
        targetType: 'USER',
        targetId: userId,
        after: { fields: ['email', 'phone'] },
        reason: String(reason).trim(),
      });

      res.json({ email: user.email, phone: user.phone || '—' });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/users/:userId/status',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_USERS),
  async (req: AuthRequest, res, next) => {
    try {
      const userId = String(req.params.userId);
      const { status, reason, durationHours } = req.body;
      if (userId === req.user?.id && status === 'SUSPENDED') {
        res.status(400).json({ error: 'You cannot suspend your own admin account' });
        return;
      }
      const beforeUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { status: true, role: true, suspendedUntil: true, suspensionReason: true },
      });
      if (!beforeUser) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      if (beforeUser.role === 'ADMIN' && status === 'SUSPENDED') {
        res.status(403).json({ error: 'Cannot suspend an ADMIN account via User Management' });
        return;
      }

      const nextStatus = status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
      if (nextStatus === 'SUSPENDED' && (!reason || !String(reason).trim())) {
        res.status(400).json({ error: 'A suspension reason is required' });
        return;
      }

      const suspendedUntil =
        nextStatus === 'SUSPENDED' && durationHours && Number(durationHours) > 0
          ? new Date(Date.now() + Number(durationHours) * 3600000)
          : null;

      const user = await prisma.$transaction(async (tx) => {
        const updated = await tx.user.update({
          where: { id: userId },
          data: {
            status: nextStatus,
            suspendedUntil: nextStatus === 'SUSPENDED' ? suspendedUntil : null,
            suspensionReason: nextStatus === 'SUSPENDED' ? String(reason).trim() : null,
            ...(nextStatus === 'SUSPENDED' ? { tokenVersion: { increment: 1 } } : {}),
          },
          select: {
            id: true,
            name: true,
            status: true,
            suspendedUntil: true,
            suspensionReason: true,
          },
        });

        if (nextStatus === 'SUSPENDED') {
          await tx.userSession.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }

        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: nextStatus === 'SUSPENDED' ? 'USER_SUSPEND' : 'USER_ACTIVATE',
          targetType: 'USER',
          targetId: userId,
          before: {
            status: beforeUser.status,
            suspendedUntil: beforeUser.suspendedUntil,
            suspensionReason: beforeUser.suspensionReason,
          },
          after: {
            status: updated.status,
            suspendedUntil: updated.suspendedUntil,
            suspensionReason: updated.suspensionReason,
            existingPaidTicketsPreserved: true,
          },
          reason: reason ? String(reason).trim() : 'Account reactivated',
        });
        return updated;
      });
      res.json({ user });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/users/:userId/force-logout',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_USERS),
  async (req: AuthRequest, res, next) => {
    try {
      const userId = String(req.params.userId);
      const { reason } = req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'A reason is required to force logout sessions' });
        return;
      }

      const result = await prisma.$transaction(async (tx) => {
        const updated = await tx.user.update({
          where: { id: userId },
          data: { tokenVersion: { increment: 1 } },
          select: { id: true, tokenVersion: true },
        });
        const revoked = await tx.userSession.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: 'USER_FORCE_LOGOUT',
          targetType: 'USER',
          targetId: userId,
          after: { tokenVersion: updated.tokenVersion, revokedSessions: revoked.count },
          reason: String(reason).trim(),
        });
        return { tokenVersion: updated.tokenVersion, revokedSessions: revoked.count };
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/users/:userId/verify-contact',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_USERS),
  async (req: AuthRequest, res, next) => {
    try {
      const userId = String(req.params.userId);
      const { emailVerified, phoneVerified, reason } = req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'A reason is required to update verification state' });
        return;
      }
      const before = await prisma.user.findUnique({
        where: { id: userId },
        select: { emailVerified: true, phoneVerified: true },
      });
      if (!before) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const u = await tx.user.update({
          where: { id: userId },
          data: {
            ...(typeof emailVerified === 'boolean' ? { emailVerified } : {}),
            ...(typeof phoneVerified === 'boolean' ? { phoneVerified } : {}),
          },
          select: { id: true, emailVerified: true, phoneVerified: true },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: 'USER_CONTACT_VERIFY',
          targetType: 'USER',
          targetId: userId,
          before,
          after: { emailVerified: u.emailVerified, phoneVerified: u.phoneVerified },
          reason: String(reason).trim(),
        });
        return u;
      });
      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/users/:userId/notes',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_USERS),
  async (req: AuthRequest, res, next) => {
    try {
      const userId = String(req.params.userId);
      const { note } = req.body;
      if (!note || !String(note).trim()) {
        res.status(400).json({ error: 'Note text is required' });
        return;
      }
      const created = await prisma.$transaction(async (tx) => {
        const n = await tx.userNote.create({
          data: {
            userId,
            authorAdminId: req.user?.id ?? null,
            authorName: req.user?.name || 'Admin',
            note: String(note).trim(),
          },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: 'USER_NOTE_ADD',
          targetType: 'USER',
          targetId: userId,
          after: { noteId: n.id },
          reason: String(note).trim(),
        });
        return n;
      });
      res.status(201).json({ note: created });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/users/:userId/flag',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_USERS),
  async (req: AuthRequest, res, next) => {
    try {
      const userId = String(req.params.userId);
      const { flaggedForReview, reason } = req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'A reason is required to flag or unflag a user' });
        return;
      }
      const before = await prisma.user.findUnique({
        where: { id: userId },
        select: { flaggedForReview: true, flagReason: true },
      });
      if (!before) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      const nextFlag = Boolean(flaggedForReview);
      const updated = await prisma.$transaction(async (tx) => {
        const u = await tx.user.update({
          where: { id: userId },
          data: {
            flaggedForReview: nextFlag,
            flagReason: nextFlag ? String(reason).trim() : null,
          },
          select: { id: true, flaggedForReview: true, flagReason: true },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: nextFlag ? 'USER_FLAG' : 'USER_UNFLAG',
          targetType: 'USER',
          targetId: userId,
          before,
          after: u,
          reason: String(reason).trim(),
        });
        return u;
      });
      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/organizers', requirePermission(ADMIN_PERMISSIONS.REVIEW_KYC), async (req, res, next) => {
  try {
    const q = req.query as Record<string, unknown>;
    const filters: OrganizerListFilters = {
      q: typeof q.q === 'string' ? q.q : typeof q.search === 'string' ? q.search : undefined,
      kycStatus: typeof q.kycStatus === 'string' ? q.kycStatus : undefined,
      status: typeof q.status === 'string' ? q.status : undefined,
      city: typeof q.city === 'string' ? q.city : undefined,
      category: typeof q.category === 'string' ? q.category : undefined,
      payoutStatus: typeof q.payoutStatus === 'string' ? q.payoutStatus : undefined,
      minEvents: q.minEvents !== undefined && q.minEvents !== '' ? Number(q.minEvents) : undefined,
      minRevenue: q.minRevenue !== undefined && q.minRevenue !== '' ? Number(q.minRevenue) : undefined,
      minRating: q.minRating !== undefined && q.minRating !== '' ? Number(q.minRating) : undefined,
      sort: typeof q.sort === 'string' ? q.sort : typeof q.sortBy === 'string' ? q.sortBy : undefined,
      page: q.page ? Number(q.page) : 1,
      limit: q.limit ? Number(q.limit) : q.pageSize ? Number(q.pageSize) : 20,
    };
    const result = await queryAdminOrganizers(filters);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/organizers/:orgId', requirePermission(ADMIN_PERMISSIONS.REVIEW_KYC), async (req: AuthRequest, res, next) => {
  try {
    const orgId = String(req.params.orgId);
    const data = await getOrganizer360(orgId, req.user!.id);
    if (!data) {
      res.status(404).json({ error: 'Organizer not found' });
      return;
    }
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get(
  '/organizers/:orgId/documents/:docId/view',
  requirePermission(ADMIN_PERMISSIONS.REVIEW_KYC),
  async (req: AuthRequest, res, next) => {
    try {
      const orgId = String(req.params.orgId);
      const docId = String(req.params.docId);
      const token = typeof req.query.token === 'string' ? req.query.token : '';
      const isDownload = req.query.download === 'true';

      const verified = verifyKycDocToken(token);
      if (!verified.valid || verified.docId !== docId || verified.adminId !== req.user!.id) {
        res.status(403).json({ error: verified.error || 'Invalid or expired document viewer token' });
        return;
      }

      if (
        isDownload &&
        !hasAdminPermission(req.user, ADMIN_PERMISSIONS.REVEAL_PII) &&
        !hasAdminPermission(req.user, ADMIN_PERMISSIONS.EXPORT_REPORTS)
      ) {
        res.status(403).json({ error: 'Downloading KYC documents requires REVEAL_PII or EXPORT_REPORTS permission' });
        return;
      }

      const doc = await prisma.organizerKycDocument.findFirst({
        where: { id: docId, organizerId: orgId },
        include: { organizer: { select: { brandName: true, legalName: true } } },
      });
      if (!doc) {
        res.status(404).json({ error: 'KYC document not found' });
        return;
      }

      await writeAuditLog({
        req,
        actor: req.user,
        action: isDownload ? 'KYC_DOCUMENT_DOWNLOAD' : 'KYC_DOCUMENT_VIEW',
        targetType: 'ORGANIZER_KYC_DOCUMENT',
        targetId: doc.id,
        after: { organizerId: orgId, docType: doc.docType, fileName: doc.fileName },
        reason: isDownload ? 'Downloaded encrypted KYC document from workbench' : 'Viewed KYC document in workbench',
      });

      res.setHeader('Cache-Control', 'no-store, private, max-age=0');
      res.setHeader(
        'Content-Disposition',
        `${isDownload ? 'attachment' : 'inline'}; filename="${doc.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`
      );

      if (doc.contentBase64) {
        const cleaned = doc.contentBase64.includes(',') ? doc.contentBase64.split(',')[1] : doc.contentBase64;
        const buf = Buffer.from(cleaned, 'base64');
        res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
        res.send(buf);
        return;
      }

      const svg = renderPrivateDocumentSvg({
        brandName: doc.organizer.brandName,
        legalName: doc.organizer.legalName,
        docType: doc.docType,
        label: doc.label,
        documentNumber: doc.documentNumber,
        fileName: doc.fileName,
      });
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.send(svg);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/organizers/:orgId/documents/:docId/decision',
  requirePermission(ADMIN_PERMISSIONS.REVIEW_KYC),
  async (req: AuthRequest, res, next) => {
    try {
      const orgId = String(req.params.orgId);
      const docId = String(req.params.docId);
      const { decision, reason } = req.body;

      if (!['APPROVED', 'REJECTED', 'REUPLOAD_REQUIRED'].includes(String(decision))) {
        res.status(400).json({ error: 'Decision must be APPROVED, REJECTED, or REUPLOAD_REQUIRED' });
        return;
      }
      if (
        (decision === 'REJECTED' || decision === 'REUPLOAD_REQUIRED') &&
        (!reason || !String(reason).trim())
      ) {
        res.status(400).json({ error: 'A specific reason is required when rejecting or requesting re-upload' });
        return;
      }

      const existingDoc = await prisma.organizerKycDocument.findFirst({
        where: { id: docId, organizerId: orgId },
        include: { organizer: true },
      });
      if (!existingDoc) {
        res.status(404).json({ error: 'KYC document not found' });
        return;
      }

      const nextDocStatus = decision as 'APPROVED' | 'REJECTED' | 'REUPLOAD_REQUIRED';
      const cleanReason = reason ? String(reason).trim() : null;

      const result = await prisma.$transaction(async (tx) => {
        const updatedDoc = await tx.organizerKycDocument.update({
          where: { id: docId },
          data: {
            status: nextDocStatus,
            rejectionReason: nextDocStatus === 'APPROVED' ? null : cleanReason,
            reviewedBy: req.user?.email || req.user?.name || 'Admin',
            reviewedAt: new Date(),
          },
        });

        const allDocs = await tx.organizerKycDocument.findMany({
          where: { organizerId: orgId },
          select: { docType: true, status: true },
        });
        const derivedKycStatus = deriveOverallKycStatus(allDocs);

        const orgUpdateData: Record<string, unknown> = {
          kycStatus: derivedKycStatus,
        };
        if (existingDoc.docType === 'BANK_PROOF' && nextDocStatus === 'APPROVED') {
          orgUpdateData.bankVerified = true;
          orgUpdateData.bankChangeAlert = false;
        }
        if (derivedKycStatus === 'VERIFIED') {
          orgUpdateData.kycNotes = 'All required KYC documents verified';
          orgUpdateData.bankChangeAlert = false;
          if (!existingDoc.organizer.kycExpiresAt) {
            orgUpdateData.kycExpiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
          }
        } else if (nextDocStatus !== 'APPROVED' && cleanReason) {
          orgUpdateData.kycNotes = `${existingDoc.label}: ${cleanReason}`;
        }

        const updatedOrg = await tx.organizerProfile.update({
          where: { id: orgId },
          data: orgUpdateData,
        });

        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: `ORGANIZER_KYC_DOC_${nextDocStatus}`,
          targetType: 'ORGANIZER_KYC_DOCUMENT',
          targetId: docId,
          before: { status: existingDoc.status, overallKycStatus: existingDoc.organizer.kycStatus },
          after: { status: updatedDoc.status, overallKycStatus: updatedOrg.kycStatus },
          reason: cleanReason || `${existingDoc.label} marked ${nextDocStatus}`,
        });

        return { updatedDoc, updatedOrg };
      });

      await prisma.event.updateMany({
        where: { organizerPgId: existingDoc.organizer.userId },
        data: { organizerVerified: result.updatedOrg.kycStatus === 'VERIFIED' },
      });

      await prisma.notification.create({
        data: {
          userPgId: existingDoc.organizer.userId,
          roleScope: 'ORGANIZER',
          type: 'SYSTEM',
          title:
            nextDocStatus === 'APPROVED'
              ? `KYC Document Approved: ${existingDoc.label}`
              : `Action Needed on ${existingDoc.label}`,
          message:
            nextDocStatus === 'APPROVED'
              ? `${existingDoc.label} was approved. Overall KYC status: ${result.updatedOrg.kycStatus}.`
              : `${existingDoc.label} was marked ${nextDocStatus === 'REUPLOAD_REQUIRED' ? 'for re-upload' : 'rejected'}: ${cleanReason}. Please upload an updated copy in Verification.`,
          actionLabel: 'Open Verification',
          link: '/organizer/verification',
        },
      });

      res.json({
        document: result.updatedDoc,
        organizer: result.updatedOrg,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/organizers/:orgId/kyc',
  requirePermission(ADMIN_PERMISSIONS.REVIEW_KYC),
  async (req: AuthRequest, res, next) => {
    try {
      const orgId = String(req.params.orgId);
      const { kycStatus, kycNotes } = req.body;
      const beforeOrg = await prisma.organizerProfile.findUnique({
        where: { id: orgId },
        select: { kycStatus: true, kycNotes: true, userId: true, brandName: true },
      });
      if (!beforeOrg) {
        res.status(404).json({ error: 'Organizer not found' });
        return;
      }

      const nextStatus =
        kycStatus === 'VERIFIED' ? 'VERIFIED' : kycStatus === 'REJECTED' ? 'REJECTED' : 'PENDING';
      if (nextStatus === 'REJECTED' && (!kycNotes || !String(kycNotes).trim())) {
        res.status(400).json({ error: 'A rejection reason (kycNotes) is required when rejecting KYC' });
        return;
      }

      const organizer = await prisma.$transaction(async (tx) => {
        const updated = await tx.organizerProfile.update({
          where: { id: orgId },
          data: {
            kycStatus: nextStatus,
            kycNotes: kycNotes ? String(kycNotes).trim() : null,
            ...(nextStatus === 'VERIFIED'
              ? {
                  bankVerified: true,
                  bankChangeAlert: false,
                  payoutHoldUntil: null,
                  kycExpiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
                }
              : {}),
          },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: `ORGANIZER_KYC_${nextStatus}`,
          targetType: 'ORGANIZER',
          targetId: orgId,
          before: { kycStatus: beforeOrg.kycStatus, kycNotes: beforeOrg.kycNotes },
          after: { kycStatus: updated.kycStatus, kycNotes: updated.kycNotes },
          reason: kycNotes ? String(kycNotes).trim() : `Organizer KYC marked ${nextStatus}`,
        });
        return updated;
      });

      await prisma.event.updateMany({
        where: { organizerPgId: organizer.userId },
        data: { organizerVerified: organizer.kycStatus === 'VERIFIED' },
      });

      await prisma.notification.create({
        data: {
          userPgId: beforeOrg.userId,
          roleScope: 'ORGANIZER',
          type: 'SYSTEM',
          title: `Organizer KYC ${nextStatus === 'VERIFIED' ? 'Verified' : nextStatus === 'REJECTED' ? 'Rejected' : 'Updated'}`,
          message:
            nextStatus === 'VERIFIED'
              ? `Congratulations! ${beforeOrg.brandName} is KYC verified and unlocked for paid events & payouts.`
              : `Your KYC status changed to ${nextStatus}${kycNotes ? `: ${String(kycNotes).trim()}` : '.'}`,
          actionLabel: 'View KYC',
          link: '/organizer/verification',
        },
      });

      res.json({ organizer });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/organizers/:orgId/reveal-pii',
  requirePermission(ADMIN_PERMISSIONS.REVIEW_KYC),
  requirePermission(ADMIN_PERMISSIONS.REVEAL_PII),
  async (req: AuthRequest, res, next) => {
    try {
      const orgId = String(req.params.orgId);
      const { reason } = req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'A reason is required to reveal masked organizer PII / bank details' });
        return;
      }

      const org = await prisma.organizerProfile.findUnique({
        where: { id: orgId },
        include: { user: { select: { email: true, phone: true } } },
      });
      if (!org) {
        res.status(404).json({ error: 'Organizer not found' });
        return;
      }

      await writeAuditLog({
        req,
        actor: req.user,
        action: 'ORGANIZER_PII_REVEAL',
        targetType: 'ORGANIZER',
        targetId: orgId,
        after: { fieldsRevealed: ['pan', 'gstin', 'bankAccountNumber', 'ifsc', 'email', 'phone'] },
        reason: String(reason).trim(),
      });

      res.json({
        pan: org.pan,
        gstin: org.gstin,
        bankAccountNumber:
          org.bankAccountNumber || (org.bankAccountLast4 ? `XXXXXX${org.bankAccountLast4}` : null),
        ifsc: org.ifsc,
        email: org.user.email,
        phone: org.user.phone,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/organizers/:orgId/status',
  requirePermission(ADMIN_PERMISSIONS.SUSPEND_ORGANIZER),
  async (req: AuthRequest, res, next) => {
    try {
      const orgId = String(req.params.orgId);
      const { status, reason } = req.body;
      if (!['ACTIVE', 'SUSPENDED'].includes(String(status))) {
        res.status(400).json({ error: 'Status must be ACTIVE or SUSPENDED' });
        return;
      }
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'A reason is required to suspend or reactivate an organizer' });
        return;
      }

      const before = await prisma.organizerProfile.findUnique({
        where: { id: orgId },
        select: { status: true, suspendedReason: true, userId: true, brandName: true },
      });
      if (!before) {
        res.status(404).json({ error: 'Organizer not found' });
        return;
      }

      const nextStatus = status as 'ACTIVE' | 'SUSPENDED';
      const updated = await prisma.$transaction(async (tx) => {
        const org = await tx.organizerProfile.update({
          where: { id: orgId },
          data: {
            status: nextStatus,
            suspendedReason: nextStatus === 'SUSPENDED' ? String(reason).trim() : null,
          },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: nextStatus === 'SUSPENDED' ? 'ORGANIZER_SUSPEND' : 'ORGANIZER_REACTIVATE',
          targetType: 'ORGANIZER',
          targetId: orgId,
          before: { status: before.status, suspendedReason: before.suspendedReason },
          after: { status: org.status, suspendedReason: org.suspendedReason },
          reason: String(reason).trim(),
        });
        return org;
      });

      await prisma.notification.create({
        data: {
          userPgId: before.userId,
          roleScope: 'ORGANIZER',
          type: 'SYSTEM',
          title:
            nextStatus === 'SUSPENDED'
              ? 'Organizer Account Suspended'
              : 'Organizer Account Reactivated',
          message:
            nextStatus === 'SUSPENDED'
              ? `Your organizer account (${before.brandName}) has been suspended: ${String(reason).trim()}. New ticket sales and payouts are paused; existing confirmed attendee tickets remain valid.`
              : `Your organizer account (${before.brandName}) is active again.`,
          actionLabel: 'Dashboard',
          link: '/organizer/dashboard',
        },
      });

      res.json({ organizer: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/organizers/:orgId/commission',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_COMMISSION),
  async (req: AuthRequest, res, next) => {
    try {
      const orgId = String(req.params.orgId);
      const { commissionRate, reason } = req.body;
      const rate = Number(commissionRate);
      if (!Number.isFinite(rate) || rate < 0 || rate > 50) {
        res.status(400).json({ error: 'Commission rate must be between 0% and 50%' });
        return;
      }
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'An approval reason is required to change organizer commission rate' });
        return;
      }

      const before = await prisma.organizerProfile.findUnique({
        where: { id: orgId },
        select: { commissionRate: true, userId: true, brandName: true },
      });
      if (!before) {
        res.status(404).json({ error: 'Organizer not found' });
        return;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const org = await tx.organizerProfile.update({
          where: { id: orgId },
          data: { commissionRate: rate, customCommissionOverride: true },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: 'ORGANIZER_COMMISSION_UPDATE',
          targetType: 'ORGANIZER',
          targetId: orgId,
          before: { commissionRate: before.commissionRate },
          after: { commissionRate: org.commissionRate },
          reason: String(reason).trim(),
        });
        return org;
      });

      await prisma.notification.create({
        data: {
          userPgId: before.userId,
          roleScope: 'ORGANIZER',
          type: 'SYSTEM',
          title: `Platform Commission Updated (${rate}%)`,
          message: `Your custom platform commission rate for ${before.brandName} has been set to ${rate}%. Note: ${String(reason).trim()}`,
          actionLabel: 'View Earnings',
          link: '/organizer/refunds-payouts',
        },
      });

      res.json({ organizer: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/organizers/:orgId/badge',
  requirePermission(ADMIN_PERMISSIONS.REVIEW_KYC),
  async (req: AuthRequest, res, next) => {
    try {
      const orgId = String(req.params.orgId);
      const { featuredBadge, reason } = req.body;
      const before = await prisma.organizerProfile.findUnique({
        where: { id: orgId },
        select: { featuredBadge: true },
      });
      if (!before) {
        res.status(404).json({ error: 'Organizer not found' });
        return;
      }

      const nextBadge = Boolean(featuredBadge);
      const updated = await prisma.$transaction(async (tx) => {
        const org = await tx.organizerProfile.update({
          where: { id: orgId },
          data: { featuredBadge: nextBadge },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: 'ORGANIZER_BADGE_UPDATE',
          targetType: 'ORGANIZER',
          targetId: orgId,
          before,
          after: { featuredBadge: org.featuredBadge },
          reason: reason ? String(reason).trim() : `Featured organizer badge set to ${nextBadge}`,
        });
        return org;
      });

      res.json({ organizer: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/organizers/:orgId/notes',
  requirePermission(ADMIN_PERMISSIONS.REVIEW_KYC),
  async (req: AuthRequest, res, next) => {
    try {
      const orgId = String(req.params.orgId);
      const { note } = req.body;
      if (!note || !String(note).trim()) {
        res.status(400).json({ error: 'Note text is required' });
        return;
      }
      const created = await prisma.$transaction(async (tx) => {
        const n = await tx.organizerNote.create({
          data: {
            organizerId: orgId,
            authorAdminId: req.user?.id ?? null,
            authorName: req.user?.name || 'Admin',
            note: String(note).trim(),
          },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: 'ORGANIZER_NOTE_ADD',
          targetType: 'ORGANIZER',
          targetId: orgId,
          after: { noteId: n.id },
          reason: String(note).trim(),
        });
        return n;
      });
      res.status(201).json({ note: created });
    } catch (err) {
      next(err);
    }
  }
);

function parsePaymentFilters(query: Record<string, unknown>): PaymentListFilters {
  return {
    q: typeof query.q === 'string' ? query.q : undefined,
    status: typeof query.status === 'string' ? query.status : undefined,
    method: typeof query.method === 'string' ? query.method : undefined,
    city: typeof query.city === 'string' ? query.city : undefined,
    category: typeof query.category === 'string' ? query.category : undefined,
    range: typeof query.range === 'string' ? query.range : '30d',
    from: typeof query.from === 'string' ? query.from : undefined,
    to: typeof query.to === 'string' ? query.to : undefined,
    minAmount:
      query.minAmount !== undefined && query.minAmount !== '' ? Number(query.minAmount) : undefined,
    maxAmount:
      query.maxAmount !== undefined && query.maxAmount !== '' ? Number(query.maxAmount) : undefined,
    failureReason: typeof query.failureReason === 'string' ? query.failureReason : undefined,
    reconciliationStatus:
      typeof query.reconciliationStatus === 'string' ? query.reconciliationStatus : undefined,
    sort: typeof query.sort === 'string' ? query.sort : 'paidAt_desc',
    page: query.page ? Number(query.page) : 1,
    limit: query.limit ? Number(query.limit) : 25,
  };
}

router.get('/payments', requirePermission(ADMIN_PERMISSIONS.VIEW_PAYMENTS), async (req, res, next) => {
  try {
    const paymentFilters = parsePaymentFilters(req.query as Record<string, unknown>);
    const dashFilters = parseFilters(req.query as Record<string, unknown>);
    const [result, summary] = await Promise.all([
      queryAdminPayments(paymentFilters),
      getAdminDashboardKpis(dashFilters),
    ]);
    res.json({ ...result, summary: summary.kpis });
  } catch (err) {
    next(err);
  }
});

router.get(
  '/payments/export',
  requirePermission(ADMIN_PERMISSIONS.VIEW_PAYMENTS),
  requirePermission(ADMIN_PERMISSIONS.EXPORT_REPORTS),
  async (req: AuthRequest, res, next) => {
    try {
      const paymentFilters = parsePaymentFilters(req.query as Record<string, unknown>);
      const csv = await buildMaskedPaymentsCsv(paymentFilters);
      await writeAuditLog({
        req,
        actor: req.user,
        action: 'PAYMENT_EXPORT_CSV',
        targetType: 'PAYMENT',
        after: { filters: paymentFilters },
        reason: 'Exported masked payment ledger CSV',
      });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="event-ghuru-payments.csv"');
      res.send(csv);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/payments/reconciliation',
  requirePermission(ADMIN_PERMISSIONS.VIEW_PAYMENTS),
  async (_req, res, next) => {
    try {
      const summary = await getReconciliationSummary();
      res.json(summary);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payments/reconciliation/scan',
  requirePermission(ADMIN_PERMISSIONS.RECONCILE_PAYMENTS),
  async (req: AuthRequest, res, next) => {
    try {
      const result = await runReconciliationScan();
      await writeAuditLog({
        req,
        actor: req.user,
        action: 'PAYMENT_RECONCILIATION_SCAN',
        targetType: 'PAYMENT',
        after: result.summary,
        reason: 'Ran database vs Razorpay webhook reconciliation scan',
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/payments/failures',
  requirePermission(ADMIN_PERMISSIONS.VIEW_PAYMENTS),
  async (req, res, next) => {
    try {
      const paymentFilters = parsePaymentFilters(req.query as Record<string, unknown>);
      const analytics = await getFailedPaymentAnalytics(paymentFilters);
      res.json(analytics);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payments/webhooks/:webhookId/replay',
  requirePermission(ADMIN_PERMISSIONS.RECONCILE_PAYMENTS),
  async (req: AuthRequest, res, next) => {
    try {
      const webhookId = String(req.params.webhookId);
      const { reason } = req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'A reason is required to replay a stored webhook event' });
        return;
      }
      const outcome = await replayStoredWebhookEvent(webhookId);
      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: 'error' in outcome ? outcome.error : 'Bulk execution failed' });
        return;
      }
      await writeAuditLog({
        req,
        actor: req.user,
        action: 'WEBHOOK_REPLAY',
        targetType: 'WEBHOOK_EVENT',
        targetId: webhookId,
        after: { matchedPaymentId: outcome.result?.matchedPaymentId ?? null },
        reason: String(reason).trim(),
      });
      res.json(outcome.result);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/payments/:paymentId',
  requirePermission(ADMIN_PERMISSIONS.VIEW_PAYMENTS),
  async (req, res, next) => {
    try {
      const paymentId = String(req.params.paymentId);
      const detail = await getPaymentDetail(paymentId);
      if (!detail) {
        res.status(404).json({ error: 'Payment transaction not found' });
        return;
      }
      res.json(detail);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payments/:paymentId/sync-razorpay',
  requirePermission(ADMIN_PERMISSIONS.RECONCILE_PAYMENTS),
  async (req: AuthRequest, res, next) => {
    try {
      const paymentId = String(req.params.paymentId);
      const { reason } = req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'A reason is required to sync payment status from Razorpay' });
        return;
      }
      const outcome = await syncPaymentFromRazorpay(paymentId);
      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: 'error' in outcome ? outcome.error : 'Bulk execution failed' });
        return;
      }
      await writeAuditLog({
        req,
        actor: req.user,
        action: 'PAYMENT_RAZORPAY_SYNC',
        targetType: 'PAYMENT',
        targetId: paymentId,
        after: { gatewayStatus: outcome.gatewayStatus },
        reason: String(reason).trim(),
      });
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payments/:paymentId/resolve-mismatch',
  requirePermission(ADMIN_PERMISSIONS.RECONCILE_PAYMENTS),
  async (req: AuthRequest, res, next) => {
    try {
      const paymentId = String(req.params.paymentId);
      const { reason } = req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'A resolution reason is required to mark a mismatch resolved' });
        return;
      }
      const before = await prisma.payment.findUnique({
        where: { id: paymentId },
        select: { status: true, reconciliationStatus: true, reconciliationNotes: true },
      });
      if (!before) {
        res.status(404).json({ error: 'Payment not found' });
        return;
      }
      if (before.status !== 'CAPTURED' && before.status !== 'REFUNDED' && before.reconciliationStatus === 'PAID_AT_RAZORPAY_ORDER_PENDING') {
        res.status(400).json({ error: 'Use Sync from Razorpay or Webhook Replay to verify gateway capture before resolving.' });
        return;
      }
      // Explicitly never allow resolving/clearing PAID_AT_RAZORPAY_ORDER_PENDING or altering Payment.status manually without gateway proof
      const updated = await prisma.$transaction(async (tx) => {
        const p = await tx.payment.update({
          where: { id: paymentId },
          data: {
            reconciliationStatus: 'RESOLVED',
            reconciliationNotes: `Resolved by ${req.user?.name || 'Admin'}: ${String(reason).trim()}`,
            reconciledAt: new Date(),
          },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: 'PAYMENT_MISMATCH_RESOLVE',
          targetType: 'PAYMENT',
          targetId: paymentId,
          before,
          after: {
            reconciliationStatus: p.reconciliationStatus,
            reconciliationNotes: p.reconciliationNotes,
          },
          reason: String(reason).trim(),
        });
        return p;
      });
      res.json({ payment: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/refunds', requirePermission(ADMIN_PERMISSIONS.PROCESS_REFUNDS), async (req, res, next) => {
  try {
    const q = req.query as Record<string, unknown>;
    const filters: RefundQueueFilters = {
      q: typeof q.q === 'string' ? q.q : undefined,
      status: typeof q.status === 'string' ? q.status : undefined,
      policyCategory: typeof q.policyCategory === 'string' ? q.policyCategory : undefined,
      reason: typeof q.reason === 'string' ? q.reason : undefined,
      event: typeof q.event === 'string' ? q.event : undefined,
      organizer: typeof q.organizer === 'string' ? q.organizer : undefined,
      minAmount: q.minAmount !== undefined && q.minAmount !== '' ? Number(q.minAmount) : undefined,
      maxAmount: q.maxAmount !== undefined && q.maxAmount !== '' ? Number(q.maxAmount) : undefined,
      minAgeHours:
        q.minAgeHours !== undefined && q.minAgeHours !== '' ? Number(q.minAgeHours) : undefined,
      sort: typeof q.sort === 'string' ? q.sort : 'oldest',
      page: q.page ? Number(q.page) : 1,
      limit: q.limit ? Number(q.limit) : 20,
    };
    const result = await queryAdminRefunds(filters);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/refunds/bulk-cancelled-event/preview',
  requirePermission(ADMIN_PERMISSIONS.PROCESS_REFUNDS),
  async (req, res, next) => {
    try {
      const { eventMongoId } = req.body;
      if (!eventMongoId) {
        res.status(400).json({ error: 'eventMongoId is required' });
        return;
      }
      const preview = await previewCancelledEventBulkRefund(String(eventMongoId));
      if (preview.status !== 200) {
        res.status(preview.status).json({ error: preview.error });
        return;
      }
      res.json(preview);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/refunds/bulk-cancelled-event/execute',
  requirePermission(ADMIN_PERMISSIONS.PROCESS_REFUNDS),
  async (req: AuthRequest, res, next) => {
    try {
      const { eventMongoId, reason } = req.body;
      if (!eventMongoId) {
        res.status(400).json({ error: 'eventMongoId is required' });
        return;
      }
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'An official cancellation/refund reason is required for bulk refunds' });
        return;
      }
      const outcome = await executeCancelledEventBulkRefund({
        req,
        actor: req.user!,
        eventMongoId: String(eventMongoId),
        reason: String(reason).trim(),
      });
      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: 'error' in outcome ? outcome.error : 'Bulk execution failed' });
        return;
      }
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/refunds/:refundId', requirePermission(ADMIN_PERMISSIONS.PROCESS_REFUNDS), async (req, res, next) => {
  try {
    const refundId = String(req.params.refundId);
    const detail = await getRefundDetail(refundId);
    if (!detail) {
      res.status(404).json({ error: 'Refund not found' });
      return;
    }
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/refunds/:refundId/process',
  requirePermission(ADMIN_PERMISSIONS.PROCESS_REFUNDS),
  async (req: AuthRequest, res, next) => {
    try {
      const refundId = String(req.params.refundId);
      const {
        decision,
        adminNotes,
        refundAmountInr,
        refundMethod,
        customerConsentedWallet,
        policyCategory,
      } = req.body;

      if (!['APPROVE', 'REJECT'].includes(String(decision))) {
        res.status(400).json({ error: 'Decision must be APPROVE or REJECT' });
        return;
      }

      const outcome = await executeRefundDecision({
        req,
        actor: req.user!,
        refundId,
        decision: decision as 'APPROVE' | 'REJECT',
        adminNotes: adminNotes ? String(adminNotes) : undefined,
        refundAmountInr: refundAmountInr !== undefined ? Number(refundAmountInr) : undefined,
        refundMethod:
          refundMethod === 'GHURU_COINS' ? 'GHURU_COINS' : 'ORIGINAL_PAYMENT',
        customerConsentedWallet: Boolean(customerConsentedWallet),
        policyCategory: policyCategory ? String(policyCategory) : undefined,
      });

      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: outcome.error, refund: outcome.refund });
        return;
      }
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/refunds/:refundId/retry',
  requirePermission(ADMIN_PERMISSIONS.PROCESS_REFUNDS),
  async (req: AuthRequest, res, next) => {
    try {
      const refundId = String(req.params.refundId);
      const { adminNotes } = req.body;
      const outcome = await executeRefundDecision({
        req,
        actor: req.user!,
        refundId,
        decision: 'RETRY',
        adminNotes: adminNotes ? String(adminNotes) : 'Manual safe retry from admin console',
      });
      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: outcome.error, refund: outcome.refund });
        return;
      }
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/refunds/:refundId/sync-status',
  requirePermission(ADMIN_PERMISSIONS.PROCESS_REFUNDS),
  async (req, res, next) => {
    try {
      const refundId = String(req.params.refundId);
      const outcome = await syncRefundStatusFromRazorpay(refundId);
      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: 'error' in outcome ? outcome.error : 'Refund sync failed' });
        return;
      }
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/analytics', requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD), async (req, res, next) => {
  try {
    const filters = parseFilters(req.query as Record<string, unknown>);
    const rawGran = typeof req.query.granularity === 'string' ? req.query.granularity : 'day';
    const granularity = rawGran === 'week' || rawGran === 'month' ? rawGran : 'day';
    const payload = await getComprehensiveAnalytics(filters, granularity);
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

router.get(
  '/analytics/export',
  requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD),
  requirePermission(ADMIN_PERMISSIONS.EXPORT_REPORTS),
  async (req: AuthRequest, res, next) => {
    try {
      const filters = parseFilters(req.query as Record<string, unknown>);
      const csv = await buildAnalyticsCsv(filters);
      await writeAuditLog({
        req,
        actor: req.user,
        action: 'ANALYTICS_EXPORT_CSV',
        targetType: 'ANALYTICS',
        after: { filters },
        reason: 'Exported reconciled analytics CSV report',
      });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="event-ghuru-analytics.csv"');
      res.send(csv);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/settings', requirePermission(ADMIN_PERMISSIONS.MANAGE_SETTINGS), async (_req, res, next) => {
  try {
    const overview = await getSettingsOverview();
    res.json(overview);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/settings/impact-preview',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_SETTINGS),
  async (req, res, next) => {
    try {
      const { kind, name, commissionPercent, convenienceFeePercent, gstPercent } = req.body;
      const before = await prisma.platformConfig.findUnique({ where: { key: 'default' } });
      if (kind === 'CITY' || kind === 'CATEGORY') {
        const impact = await getCityOrCategoryImpact(kind, String(name || ''));
        res.json({ impact });
        return;
      }
      const sampleSubtotal = 1000;
      const currentSnap = computeOrderFeeSnapshot({
        subtotalInr: sampleSubtotal,
        commissionPercent: before?.commissionPercent ?? 8.0,
        convenienceFeePercent: before?.convenienceFeePercent ?? 6.5,
        gstPercent: before?.gstPercent ?? 18.0,
      });
      const proposedSnap = computeOrderFeeSnapshot({
        subtotalInr: sampleSubtotal,
        commissionPercent:
          commissionPercent !== undefined
            ? Number(commissionPercent)
            : before?.commissionPercent ?? 8.0,
        convenienceFeePercent:
          convenienceFeePercent !== undefined
            ? Number(convenienceFeePercent)
            : before?.convenienceFeePercent ?? 6.5,
        gstPercent: gstPercent !== undefined ? Number(gstPercent) : before?.gstPercent ?? 18.0,
      });
      res.json({ sampleSubtotalInr: sampleSubtotal, currentSnap, proposedSnap });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/settings',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_SETTINGS),
  async (req: AuthRequest, res, next) => {
    try {
      const {
        commissionPercent,
        convenienceFeePercent,
        gstPercent,
        highValueRefundThresholdInr,
        pricingEffectiveFrom,
        categoryCommissions,
        activeCities,
        activeCategories,
        featuredBannerSlots,
        notificationTemplates,
        cmsPages,
        announcementBar,
        featureFlags,
        maintenanceMode,
        reason,
      } = req.body;

      const touchesHighImpactField =
        commissionPercent !== undefined ||
        convenienceFeePercent !== undefined ||
        gstPercent !== undefined ||
        highValueRefundThresholdInr !== undefined ||
        Array.isArray(categoryCommissions) ||
        maintenanceMode !== undefined;

      if (touchesHighImpactField) {
        if (!hasAdminPermission(req.user, ADMIN_PERMISSIONS.HIGH_IMPACT_SETTINGS)) {
          res.status(403).json({
            error:
              'Modifying global pricing, refund thresholds, or maintenance mode requires HIGH_IMPACT_SETTINGS permission.',
          });
          return;
        }
        if (!reason || !String(reason).trim()) {
          res.status(400).json({
            error: 'An audit reason is required for pricing, threshold, or maintenance changes.',
          });
          return;
        }
      }

      const before = await prisma.platformConfig.findUnique({ where: { key: 'default' } });
      const highImpact =
        touchesHighImpactField &&
        isHighImpactSettingsChange(
          req.body as Record<string, unknown>,
          (before as Record<string, unknown> | null) ?? null
        );

      const nextVersion = (before?.version ?? 1) + 1;
      const existingFlags =
        before?.featureFlags && typeof before.featureFlags === 'object'
          ? (before.featureFlags as Record<string, unknown>)
          : {};
      const mergedFlags =
        featureFlags !== undefined && typeof featureFlags === 'object' && featureFlags !== null
          ? { ...existingFlags, ...(featureFlags as Record<string, unknown>) }
          : undefined;

      const updateFields: Prisma.PlatformConfigUpdateInput = {
        version: nextVersion,
        ...(commissionPercent !== undefined ? { commissionPercent: Number(commissionPercent) } : {}),
        ...(convenienceFeePercent !== undefined
          ? { convenienceFeePercent: Number(convenienceFeePercent) }
          : {}),
        ...(gstPercent !== undefined ? { gstPercent: Number(gstPercent) } : {}),
        ...(highValueRefundThresholdInr !== undefined
          ? { highValueRefundThresholdInr: Number(highValueRefundThresholdInr) }
          : {}),
        ...(pricingEffectiveFrom ? { pricingEffectiveFrom: new Date(pricingEffectiveFrom) } : {}),
        ...(Array.isArray(categoryCommissions)
          ? { categoryCommissions: categoryCommissions as Prisma.InputJsonValue }
          : {}),
        ...(Array.isArray(activeCities)
          ? { activeCities: activeCities as Prisma.InputJsonValue }
          : {}),
        ...(Array.isArray(activeCategories)
          ? { activeCategories: activeCategories as Prisma.InputJsonValue }
          : {}),
        ...(Array.isArray(featuredBannerSlots)
          ? { featuredBannerSlots: featuredBannerSlots as Prisma.InputJsonValue }
          : {}),
        ...(Array.isArray(notificationTemplates)
          ? { notificationTemplates: notificationTemplates as Prisma.InputJsonValue }
          : {}),
        ...(Array.isArray(cmsPages) ? { cmsPages: cmsPages as Prisma.InputJsonValue } : {}),
        ...(announcementBar !== undefined
          ? { announcementBar: announcementBar as Prisma.InputJsonValue }
          : {}),
        ...(mergedFlags !== undefined
          ? { featureFlags: mergedFlags as Prisma.InputJsonValue }
          : {}),
        ...(maintenanceMode !== undefined
          ? { maintenanceMode: maintenanceMode as Prisma.InputJsonValue }
          : {}),
      };

      const config = await prisma.platformConfig.upsert({
        where: { key: 'default' },
        update: updateFields,
        create: {
          key: 'default',
          version: nextVersion,
          ...(commissionPercent !== undefined ? { commissionPercent: Number(commissionPercent) } : {}),
          ...(convenienceFeePercent !== undefined
            ? { convenienceFeePercent: Number(convenienceFeePercent) }
            : {}),
          ...(gstPercent !== undefined ? { gstPercent: Number(gstPercent) } : {}),
          ...(highValueRefundThresholdInr !== undefined
            ? { highValueRefundThresholdInr: Number(highValueRefundThresholdInr) }
            : {}),
          ...(pricingEffectiveFrom ? { pricingEffectiveFrom: new Date(pricingEffectiveFrom) } : {}),
          ...(Array.isArray(categoryCommissions)
            ? { categoryCommissions: categoryCommissions as Prisma.InputJsonValue }
            : {}),
          ...(Array.isArray(activeCities)
            ? { activeCities: activeCities as Prisma.InputJsonValue }
            : {}),
          ...(Array.isArray(activeCategories)
            ? { activeCategories: activeCategories as Prisma.InputJsonValue }
            : {}),
          ...(Array.isArray(featuredBannerSlots)
            ? { featuredBannerSlots: featuredBannerSlots as Prisma.InputJsonValue }
            : {}),
          ...(Array.isArray(notificationTemplates)
            ? { notificationTemplates: notificationTemplates as Prisma.InputJsonValue }
            : {}),
          ...(Array.isArray(cmsPages) ? { cmsPages: cmsPages as Prisma.InputJsonValue } : {}),
          ...(announcementBar !== undefined
            ? { announcementBar: announcementBar as Prisma.InputJsonValue }
            : {}),
          ...(mergedFlags !== undefined
            ? { featureFlags: mergedFlags as Prisma.InputJsonValue }
            : {}),
          ...(maintenanceMode !== undefined
            ? { maintenanceMode: maintenanceMode as Prisma.InputJsonValue }
            : {}),
        },
      });

      await prisma.settingsVersion.create({
        data: {
          configKey: 'default',
          version: nextVersion,
          snapshotJson: config as unknown as Prisma.InputJsonValue,
          changedByEmail: req.user?.email || 'admin',
          changedByName: req.user?.name || 'Admin',
          reason: reason ? String(reason).trim() : 'Platform configuration update',
          summary: Object.keys(req.body)
            .filter((k) => k !== 'reason')
            .join(', '),
        },
      });

      await writeAuditLog({
        req,
        actor: req.user,
        action: highImpact ? 'SETTINGS_HIGH_IMPACT_UPDATE' : 'SETTINGS_UPDATE',
        targetType: 'SETTINGS',
        targetId: 'default',
        before: before ?? undefined,
        after: config ?? undefined,
        reason: reason ? String(reason).trim() : 'Platform configuration update',
      });

      res.json({ config });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/settings/rollback/:versionId',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_SETTINGS),
  requirePermission(ADMIN_PERMISSIONS.HIGH_IMPACT_SETTINGS),
  async (req: AuthRequest, res, next) => {
    try {
      const versionId = String(req.params.versionId);
      const { reason } = req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'A rollback reason is required for audit trail.' });
        return;
      }

      const targetVer = await prisma.settingsVersion.findUnique({ where: { id: versionId } });
      if (!targetVer || !targetVer.snapshotJson) {
        res.status(404).json({ error: 'Target settings version not found' });
        return;
      }

      const before = await prisma.platformConfig.findUnique({ where: { key: 'default' } });
      const nextVersion = (before?.version ?? 1) + 1;
      const snap = { ...asJsonObject(targetVer.snapshotJson) };
      delete snap._id;
      delete snap.id;
      delete snap.key;
      delete snap.createdAt;
      delete snap.updatedAt;
      snap.version = nextVersion;

      const restored = await prisma.platformConfig.upsert({
        where: { key: 'default' },
        update: snap as Prisma.PlatformConfigUpdateInput,
        create: {
          key: 'default',
          ...(snap as Prisma.PlatformConfigCreateInput),
        },
      });

      await prisma.settingsVersion.create({
        data: {
          configKey: 'default',
          version: nextVersion,
          snapshotJson: restored as unknown as Prisma.InputJsonValue,
          changedByEmail: req.user?.email || 'admin',
          changedByName: req.user?.name || 'Admin',
          reason: `Rollback to v${targetVer.version}: ${String(reason).trim()}`,
          summary: `Rollback from v${nextVersion - 1} to v${targetVer.version}`,
        },
      });

      await writeAuditLog({
        req,
        actor: req.user,
        action: 'SETTINGS_ROLLBACK',
        targetType: 'SETTINGS',
        targetId: 'default',
        before: before ?? undefined,
        after: restored ?? undefined,
        reason: `Rollback to v${targetVer.version}: ${String(reason).trim()}`,
      });

      res.json({ config: restored, rolledBackToVersion: targetVer.version });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/settings/coupons',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_SETTINGS),
  async (req: AuthRequest, res, next) => {
    try {
      const {
        code,
        discountType,
        discountValue,
        maxDiscountInr,
        minOrderInr,
        usageLimit,
        perUserLimit,
        applicableCategory,
        applicableOrganizerId,
        startsAt,
        expiresAt,
        notes,
      } = req.body;
      if (!code || !String(code).trim() || !Number.isFinite(Number(discountValue))) {
        res.status(400).json({ error: 'Valid coupon code and discountValue are required' });
        return;
      }

      const cleanCode = String(code).trim().toUpperCase();
      const created = await prisma.$transaction(async (tx) => {
        const coupon = await tx.promoCode.create({
          data: {
            code: cleanCode,
            discountType: discountType === 'FLAT' ? 'FLAT' : 'PERCENT',
            discountValue: Math.max(1, Math.round(Number(discountValue))),
            maxDiscountInr: maxDiscountInr ? Math.round(Number(maxDiscountInr)) : null,
            minOrderInr: minOrderInr ? Math.max(0, Math.round(Number(minOrderInr))) : 0,
            usageLimit: usageLimit ? Math.max(1, Math.round(Number(usageLimit))) : 500,
            perUserLimit: perUserLimit ? Math.max(1, Math.round(Number(perUserLimit))) : 1,
            applicableCategory: applicableCategory ? String(applicableCategory) : null,
            applicableOrganizerId: applicableOrganizerId ? String(applicableOrganizerId) : null,
            startsAt: startsAt ? new Date(startsAt) : null,
            expiresAt: expiresAt ? new Date(expiresAt) : null,
            notes: notes ? String(notes).trim() : null,
          },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: 'COUPON_CREATE',
          targetType: 'PROMO_CODE',
          targetId: coupon.id,
          after: coupon,
          reason: notes ? String(notes).trim() : `Created promo code ${cleanCode}`,
        });
        return coupon;
      });
      res.status(201).json({ coupon: created });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/settings/coupons/:promoId',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_SETTINGS),
  async (req: AuthRequest, res, next) => {
    try {
      const promoId = String(req.params.promoId);
      const { active, usageLimit, perUserLimit, expiresAt } = req.body;
      const before = await prisma.promoCode.findUnique({ where: { id: promoId } });
      if (!before) {
        res.status(404).json({ error: 'Coupon not found' });
        return;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const coupon = await tx.promoCode.update({
          where: { id: promoId },
          data: {
            ...(typeof active === 'boolean' ? { active } : {}),
            ...(usageLimit !== undefined ? { usageLimit: Math.max(1, Number(usageLimit)) } : {}),
            ...(perUserLimit !== undefined ? { perUserLimit: Math.max(1, Number(perUserLimit)) } : {}),
            ...(expiresAt !== undefined ? { expiresAt: expiresAt ? new Date(expiresAt) : null } : {}),
          },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: 'COUPON_UPDATE',
          targetType: 'PROMO_CODE',
          targetId: promoId,
          before,
          after: coupon,
          reason: `Updated coupon ${coupon.code}`,
        });
        return coupon;
      });
      res.json({ coupon: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/settings/featured-events',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_SETTINGS),
  async (req: AuthRequest, res, next) => {
    try {
      const { eventId, featured, reason } = req.body;
      if (!eventId) {
        res.status(400).json({ error: 'eventId is required' });
        return;
      }
      const existingEv = await prisma.event.findUnique({ where: { id: String(eventId) } });
      if (!existingEv) {
        res.status(404).json({ error: 'Event not found' });
        return;
      }
      const ev = withMongoId(
        await prisma.event.update({
          where: { id: String(eventId) },
          data: { featured: Boolean(featured) },
        })
      );
      await writeAuditLog({
        req,
        actor: req.user,
        action: 'FEATURED_EVENT_TOGGLE',
        targetType: 'EVENT',
        targetId: String(ev._id),
        after: { featured: ev.featured },
        reason: reason ? String(reason).trim() : `Set featured=${Boolean(featured)}`,
      });
      res.json({ event: ev });
    } catch (err) {
      next(err);
    }
  }
);

// ===================== PHASE 10: ADMIN SECURITY, RBAC, AUDIT, NOTIFICATIONS & HEALTH =====================

router.patch(
  '/notifications/mark-all-read',
  requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD),
  async (_req, res, next) => {
    try {
      await prisma.notification.updateMany({ where: { roleScope: 'ADMIN', read: false }, data: { read: true } });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/health/details', requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD), async (_req, res, next) => {
  try {
    const [report, history, secCfg] = await Promise.all([
      checkSystemHealth(),
      getHealthHistoryAndIncidents(),
      prisma.platformConfig
        .findUnique({ where: { key: 'default' }, select: { securityConfig: true } })
        .catch(() => null),
    ]);
    res.json({
      ...report,
      history: history.snapshots,
      incidents: history.incidents,
      securityConfig: secCfg?.securityConfig ?? null,
    });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/security/alert-rules',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_SETTINGS),
  requirePermission(ADMIN_PERMISSIONS.HIGH_IMPACT_SETTINGS),
  async (req: AuthRequest, res, next) => {
    try {
      const { alertThresholds, ipAllowlistEnabled, superAdminIpAllowlist, adminSessionTimeoutHours, reason } =
        req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'An audit reason is required to modify alert thresholds or security rules.' });
        return;
      }
      const before = await prisma.platformConfig.findUnique({
        where: { key: 'default' },
        select: { securityConfig: true },
      });
      const currentSec = asJsonObject(before?.securityConfig);

      const nextSec = {
        ...currentSec,
        ...(alertThresholds ? { alertThresholds } : {}),
        ...(typeof ipAllowlistEnabled === 'boolean' ? { ipAllowlistEnabled } : {}),
        ...(Array.isArray(superAdminIpAllowlist) ? { superAdminIpAllowlist } : {}),
        ...(adminSessionTimeoutHours !== undefined
          ? { adminSessionTimeoutHours: Math.max(1, Math.min(72, Number(adminSessionTimeoutHours) || 12)) }
          : {}),
      };

      const updated = await prisma.platformConfig.upsert({
        where: { key: 'default' },
        update: { securityConfig: nextSec as Prisma.InputJsonValue },
        create: { key: 'default', securityConfig: nextSec as Prisma.InputJsonValue },
      });

      await writeAuditLog({
        req,
        actor: req.user,
        action: 'SECURITY_RULES_UPDATE',
        targetType: 'SECURITY',
        targetId: 'default',
        before: currentSec,
        after: nextSec,
        reason: String(reason).trim(),
      });

      res.json({ securityConfig: (updated as { securityConfig?: unknown } | null)?.securityConfig });
    } catch (err) {
      next(err);
    }
  }
);

function parseAuditFilters(q: Record<string, unknown>): AuditLogFilters {
  return {
    q: typeof q.q === 'string' ? q.q : undefined,
    actor: typeof q.actor === 'string' ? q.actor : undefined,
    action: typeof q.action === 'string' ? q.action : undefined,
    targetType: typeof q.targetType === 'string' ? q.targetType : undefined,
    targetId: typeof q.targetId === 'string' ? q.targetId : undefined,
    from: typeof q.from === 'string' ? q.from : undefined,
    to: typeof q.to === 'string' ? q.to : undefined,
    page: q.page ? Number(q.page) : 1,
    limit: q.limit ? Number(q.limit) : 25,
  };
}

router.get(
  '/security/login-activity',
  requirePermission(ADMIN_PERMISSIONS.VIEW_AUDIT_LOGS),
  async (_req, res, next) => {
    try {
      const [sessions, authLogs] = await Promise.all([
        prisma.userSession.findMany({
          orderBy: { lastSeenAt: 'desc' },
          take: 50,
          select: {
            id: true,
            userId: true,
            deviceLabel: true,
            ipAddress: true,
            lastSeenAt: true,
            revokedAt: true,
            createdAt: true,
            user: {
              select: { name: true, email: true, role: true },
            },
          },
        }),
        prisma.adminAuditLog.findMany({
          where: {
            OR: [
              { action: { contains: 'LOGIN' } },
              { action: { contains: 'AUTH' } },
              { action: { contains: '2FA' } },
              { action: { contains: 'TOTP' } },
              { action: { contains: 'REVOKE' } },
              { action: { contains: 'SUSPEND' } },
            ],
          },
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: {
            id: true,
            actorEmail: true,
            actorName: true,
            actorRole: true,
            action: true,
            targetType: true,
            reason: true,
            ipAddress: true,
            createdAt: true,
          },
        }),
      ]);

      // Detect real suspicious signals from session IPs and auth audit entries
      const ipsByUser = new Map<string, { name: string; email: string; ips: Set<string> }>();
      for (const s of sessions) {
        if (s.revokedAt || !s.ipAddress) continue;
        const entry = ipsByUser.get(s.userId) || {
          name: s.user.name,
          email: s.user.email,
          ips: new Set<string>(),
        };
        entry.ips.add(s.ipAddress);
        ipsByUser.set(s.userId, entry);
      }

      const suspiciousFlags: Array<{
        id: string;
        severity: 'HIGH' | 'MEDIUM';
        type: string;
        summary: string;
        detectedAt: string;
      }> = [];

      for (const [userId, info] of ipsByUser.entries()) {
        if (info.ips.size >= 3) {
          suspiciousFlags.push({
            id: `multi-ip-${userId}`,
            severity: 'MEDIUM',
            type: 'MULTI_IP_SESSION',
            summary: `${info.name} (${maskEmail(info.email)}) has active sessions across ${info.ips.size} distinct IPs`,
            detectedAt: new Date().toISOString(),
          });
        }
      }

      const failCounts = new Map<string, { count: number; lastAt: Date; ip: string | null }>();
      for (const log of authLogs) {
        if (!/FAIL|DENIED|INVALID/i.test(log.action)) continue;
        const key = log.ipAddress || log.actorEmail || 'unknown';
        const prev = failCounts.get(key);
        if (prev) {
          prev.count += 1;
          if (log.createdAt > prev.lastAt) prev.lastAt = log.createdAt;
        } else {
          failCounts.set(key, { count: 1, lastAt: log.createdAt, ip: log.ipAddress });
        }
      }
      for (const [key, info] of failCounts.entries()) {
        if (info.count >= 3) {
          suspiciousFlags.push({
            id: `auth-fail-${key}`,
            severity: 'HIGH',
            type: 'REPEATED_AUTH_FAILURE',
            summary: `${info.count} failed authentication events from ${info.ip || maskEmail(key)}`,
            detectedAt: info.lastAt.toISOString(),
          });
        }
      }

      res.json({
        generatedAt: new Date().toISOString(),
        sessions: sessions.map((s) => ({
          id: s.id,
          userId: s.userId,
          userName: s.user.name,
          userEmailMasked: maskEmail(s.user.email),
          userRole: s.user.role,
          deviceLabel: s.deviceLabel,
          ipAddress: s.ipAddress || 'unknown',
          lastSeenAt: s.lastSeenAt,
          revokedAt: s.revokedAt,
        })),
        authLogs: authLogs.map((l) => ({
          ...l,
          actorEmailMasked: maskEmail(l.actorEmail),
        })),
        suspiciousFlags,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/users/reported-accounts',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_USERS),
  async (_req, res, next) => {
    try {
      const reports = await prisma.moderationReport.findMany({
        where: {
          status: { in: ['OPEN', 'ESCALATED'] },
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: {
          id: true,
          targetType: true,
          targetId: true,
          targetTitle: true,
          targetOwnerId: true,
          organizerName: true,
          city: true,
          reason: true,
          severity: true,
          status: true,
          createdAt: true,
        },
      });

      const grouped = new Map<
        string,
        {
          accountKey: string;
          targetOwnerId: string | null;
          label: string;
          targetType: string;
          city: string;
          reportCount: number;
          highestSeverity: string;
          latestReason: string;
          latestAt: Date;
        }
      >();

      const rank: Record<string, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };
      for (const r of reports) {
        const key = r.targetOwnerId || `${r.targetType}:${r.targetId}`;
        const prev = grouped.get(key);
        if (prev) {
          prev.reportCount += 1;
          if ((rank[r.severity] || 0) > (rank[prev.highestSeverity] || 0)) {
            prev.highestSeverity = r.severity;
          }
          if (r.createdAt > prev.latestAt) {
            prev.latestAt = r.createdAt;
            prev.latestReason = r.reason;
          }
        } else {
          grouped.set(key, {
            accountKey: key,
            targetOwnerId: r.targetOwnerId,
            label: r.organizerName || r.targetTitle,
            targetType: r.targetType,
            city: r.city || '—',
            reportCount: 1,
            highestSeverity: r.severity,
            latestReason: r.reason,
            latestAt: r.createdAt,
          });
        }
      }

      const accounts = Array.from(grouped.values()).sort(
        (a, b) => (rank[b.highestSeverity] || 0) - (rank[a.highestSeverity] || 0) || b.reportCount - a.reportCount,
      );

      res.json({
        totalOpenReports: reports.length,
        reportedAccounts: accounts,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/audit-logs', requirePermission(ADMIN_PERMISSIONS.VIEW_AUDIT_LOGS), async (req, res, next) => {
  try {
    const result = await queryAdminAuditLogs(parseAuditFilters(req.query as Record<string, unknown>));
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get(
  '/audit-logs/export',
  requirePermission(ADMIN_PERMISSIONS.VIEW_AUDIT_LOGS),
  requirePermission(ADMIN_PERMISSIONS.EXPORT_REPORTS),
  async (req: AuthRequest, res, next) => {
    try {
      const filters = parseAuditFilters(req.query as Record<string, unknown>);
      const csv = await buildAuditLogsCsv(filters);
      await writeAuditLog({
        req,
        actor: req.user,
        action: 'AUDIT_LOG_EXPORT_CSV',
        targetType: 'AUDIT',
        after: { filters },
        reason: 'Exported immutable admin audit trail CSV',
      });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="event-ghuru-audit-logs.csv"');
      res.send(csv);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/admins', requirePermission(ADMIN_PERMISSIONS.MANAGE_ADMINS), async (_req, res, next) => {
  try {
    const [admins, invites] = await Promise.all([
      prisma.user.findMany({
        where: { role: 'ADMIN' },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          status: true,
          adminSubRole: true,
          adminPermissions: true,
          twoFactorEnabled: true,
          twoFactorSecret: true,
          failedLoginAttempts: true,
          lockedUntil: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.adminInvite.findMany({
        where: { acceptedAt: null, revokedAt: null },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    res.json({
      admins: admins.map((a) => ({
        ...a,
        twoFactorSecret: undefined,
        totpEnrolled: Boolean(a.twoFactorSecret && a.twoFactorSecret.length >= 16),
      })),
      invites,
      rolePresets: ROLE_PERMISSION_PRESETS,
      allPermissions: Object.values(ADMIN_PERMISSIONS),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/admins/invite', requirePermission(ADMIN_PERMISSIONS.MANAGE_ADMINS), async (req: AuthRequest, res, next) => {
  try {
    const { email, name, adminSubRole, permissions, reason } = req.body;
    if (!email || !name || !adminSubRole) {
      res.status(400).json({ error: 'email, name, and adminSubRole are required' });
      return;
    }
    if (!reason || !String(reason).trim()) {
      res.status(400).json({ error: 'An audit reason is required to invite an admin' });
      return;
    }

    const cleanRole = String(adminSubRole).toUpperCase();
    const assignedPerms =
      Array.isArray(permissions) && permissions.length > 0
        ? permissions.map(String)
        : ROLE_PERMISSION_PRESETS[cleanRole] || ROLE_PERMISSION_PRESETS.SUPPORT;

    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const invite = await prisma.$transaction(async (tx) => {
      const inv = await tx.adminInvite.create({
        data: {
          email: String(email).toLowerCase().trim(),
          name: String(name).trim(),
          adminSubRole: cleanRole,
          permissions: assignedPerms,
          tokenHash,
          invitedById: req.user?.id ?? null,
          invitedByName: req.user?.name || 'Super Admin',
          expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
        },
      });
      await writeAuditLog({
        req,
        tx,
        actor: req.user,
        action: 'ADMIN_INVITE_CREATE',
        targetType: 'ADMIN_INVITE',
        targetId: inv.id,
        after: { email: inv.email, adminSubRole: cleanRole, permissions: assignedPerms },
        reason: String(reason).trim(),
      });
      return inv;
    });

    res.status(201).json({ invite, inviteToken: rawToken });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/admins/:adminId/role',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_ADMINS),
  async (req: AuthRequest, res, next) => {
    try {
      const adminId = String(req.params.adminId);
      const { adminSubRole, permissions, reason } = req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'An audit reason is required to modify admin role/permissions' });
        return;
      }

      const before = await prisma.user.findUnique({
        where: { id: adminId },
        select: { role: true, adminSubRole: true, adminPermissions: true },
      });
      if (!before || before.role !== 'ADMIN') {
        res.status(404).json({ error: 'Admin user not found' });
        return;
      }

      const cleanRole = String(adminSubRole || before.adminSubRole || 'SUPPORT').toUpperCase();
      const nextPerms =
        Array.isArray(permissions) && permissions.length > 0
          ? permissions.map(String)
          : ROLE_PERMISSION_PRESETS[cleanRole] || ROLE_PERMISSION_PRESETS.SUPPORT;

      const updated = await prisma.$transaction(async (tx) => {
        const u = await tx.user.update({
          where: { id: adminId },
          data: {
            adminSubRole: cleanRole,
            adminPermissions: nextPerms,
            tokenVersion: { increment: 1 },
          },
          select: { id: true, name: true, email: true, adminSubRole: true, adminPermissions: true },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: 'ADMIN_ROLE_UPDATE',
          targetType: 'ADMIN_USER',
          targetId: adminId,
          before,
          after: { adminSubRole: u.adminSubRole, adminPermissions: u.adminPermissions },
          reason: String(reason).trim(),
        });
        return u;
      });
      res.json({ admin: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/admins/:adminId/status',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_ADMINS),
  async (req: AuthRequest, res, next) => {
    try {
      const adminId = String(req.params.adminId);
      const { status, reason } = req.body;
      if (!['ACTIVE', 'SUSPENDED'].includes(String(status))) {
        res.status(400).json({ error: 'Status must be ACTIVE or SUSPENDED' });
        return;
      }
      if (adminId === req.user?.id && status === 'SUSPENDED') {
        res.status(400).json({ error: 'Cannot deactivate your own admin account' });
        return;
      }
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'An audit reason is required to activate or deactivate an admin' });
        return;
      }
      const before = await prisma.user.findUnique({
        where: { id: adminId },
        select: { role: true, status: true },
      });
      if (!before || before.role !== 'ADMIN') {
        res.status(404).json({ error: 'Admin user not found' });
        return;
      }

      const nextStatus = status as 'ACTIVE' | 'SUSPENDED';
      const updated = await prisma.$transaction(async (tx) => {
        const u = await tx.user.update({
          where: { id: adminId },
          data: {
            status: nextStatus,
            suspensionReason: nextStatus === 'SUSPENDED' ? String(reason).trim() : null,
            ...(nextStatus === 'SUSPENDED' ? { tokenVersion: { increment: 1 } } : {}),
          },
          select: { id: true, name: true, email: true, status: true },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: nextStatus === 'SUSPENDED' ? 'ADMIN_DEACTIVATE' : 'ADMIN_REACTIVATE',
          targetType: 'ADMIN_USER',
          targetId: adminId,
          before,
          after: { status: u.status },
          reason: String(reason).trim(),
        });
        return u;
      });
      res.json({ admin: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/admins/:adminId/reset-2fa',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_ADMINS),
  async (req: AuthRequest, res, next) => {
    try {
      if (req.user?.adminSubRole !== 'SUPER_ADMIN') {
        res.status(403).json({ error: 'Only SUPER_ADMIN may reset another admin’s 2FA enrollment' });
        return;
      }
      const adminId = String(req.params.adminId);
      const { reason } = req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'A mandatory reason is required to reset 2FA' });
        return;
      }
      const target = await prisma.user.findUnique({ where: { id: adminId } });
      if (!target || target.role !== 'ADMIN') {
        res.status(404).json({ error: 'Admin user not found' });
        return;
      }

      const recoverySet = generateRecoveryCodes(4);
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: adminId },
          data: {
            twoFactorEnabled: false,
            twoFactorSecret: null,
            twoFactorRecoveryHashes: recoverySet.hashes,
            failedLoginAttempts: 0,
            lockedUntil: null,
            tokenVersion: { increment: 1 },
          },
        });
        await tx.userSession.updateMany({
          where: { userId: adminId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: 'ADMIN_2FA_RESET',
          targetType: 'ADMIN_USER',
          targetId: adminId,
          before: { twoFactorEnabled: target.twoFactorEnabled },
          after: { twoFactorEnabled: false, issuedRecoveryCodesCount: recoverySet.plaintext.length },
          reason: String(reason).trim(),
        });
      });

      res.json({
        ok: true,
        message: 'Admin 2FA reset; all active sessions revoked. Deliver a one-time recovery code securely.',
        oneTimeRecoveryCodes: recoverySet.plaintext,
      });
    } catch (err) {
      next(err);
    }
  }
);

// Self-service Admin Profile, TOTP Enrollment, Recovery Codes & Active Sessions
router.get('/profile', async (req: AuthRequest, res, next) => {
  try {
    const [user, sessions] = await Promise.all([
      prisma.user.findUnique({
        where: { id: req.user!.id },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          avatarUrl: true,
          adminSubRole: true,
          adminPermissions: true,
          adminNotifPrefs: true,
          twoFactorEnabled: true,
          twoFactorSecret: true,
          twoFactorRecoveryHashes: true,
          createdAt: true,
        },
      }),
      prisma.userSession.findMany({
        where: { userId: req.user!.id },
        orderBy: { lastSeenAt: 'desc' },
        take: 20,
      }),
    ]);

    if (!user) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }

    res.json({
      profile: {
        ...user,
        twoFactorSecret: undefined,
        twoFactorRecoveryHashes: undefined,
        recoveryCodesRemaining: user.twoFactorRecoveryHashes.length,
        totpEnrolled: Boolean(
          user.twoFactorSecret && user.twoFactorSecret.length >= 16
        ),
      },
      sessions: sessions.map((s) => ({
        ...s,
        locationHint: formatIpLocationHint(s.ipAddress),
        current: s.id === req.user?.sessionId,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/profile', async (req: AuthRequest, res, next) => {
  try {
    const { name, phone, avatarUrl, adminNotifPrefs } = req.body;
    const updated = await prisma.user.update({
      where: { id: req.user!.id },
      data: {
        ...(name !== undefined ? { name: String(name).trim() } : {}),
        ...(phone !== undefined ? { phone: phone ? String(phone).trim() : null } : {}),
        ...(avatarUrl !== undefined ? { avatarUrl: avatarUrl ? String(avatarUrl) : null } : {}),
        ...(adminNotifPrefs !== undefined ? { adminNotifPrefs } : {}),
      },
      select: { id: true, name: true, email: true, phone: true, avatarUrl: true, adminNotifPrefs: true },
    });
    await writeAuditLog({
      req,
      actor: req.user,
      action: 'ADMIN_PROFILE_UPDATE',
      targetType: 'ADMIN_USER',
      targetId: req.user!.id,
      after: { name: updated.name, phone: updated.phone },
    });
    res.json({ profile: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/profile/password', async (req: AuthRequest, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword || String(newPassword).length < 8) {
      res.status(400).json({ error: 'Current password and new password (min 8 chars) required' });
      return;
    }
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user || !(await bcrypt.compare(String(currentPassword), user.passwordHash))) {
      res.status(401).json({ error: 'Current password is incorrect' });
      return;
    }
    const passwordHash = await bcrypt.hash(String(newPassword), 10);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: req.user!.id },
        data: { passwordHash, tokenVersion: { increment: 1 } },
      });
      await writeAuditLog({
        req,
        tx,
        actor: req.user,
        action: 'ADMIN_PASSWORD_CHANGE',
        targetType: 'ADMIN_USER',
        targetId: req.user!.id,
        reason: 'Self-service password update',
      });
    });
    res.json({ ok: true, message: 'Password updated cleanly.' });
  } catch (err) {
    next(err);
  }
});

router.post('/profile/totp/setup', async (req: AuthRequest, res, next) => {
  try {
    const secret = generateBase32Secret(20);
    const otpauthUrl = buildOtpAuthUri(req.user!.email, secret);
    res.json({ secret, otpauthUrl });
  } catch (err) {
    next(err);
  }
});

router.post('/profile/totp/verify', async (req: AuthRequest, res, next) => {
  try {
    const { secret, totpCode } = req.body;
    if (!secret || !totpCode || !verifyTotpCode(String(secret), String(totpCode))) {
      res.status(400).json({ error: 'Invalid 6-digit authenticator verification code' });
      return;
    }
    const recovery = generateRecoveryCodes(8);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: req.user!.id },
        data: {
          twoFactorEnabled: true,
          twoFactorSecret: String(secret).toUpperCase(),
          twoFactorRecoveryHashes: recovery.hashes,
        },
      });
      await writeAuditLog({
        req,
        tx,
        actor: req.user,
        action: 'ADMIN_TOTP_ENROLLED',
        targetType: 'ADMIN_USER',
        targetId: req.user!.id,
        after: { twoFactorEnabled: true, recoveryCodesGenerated: recovery.plaintext.length },
        reason: 'Enrolled authenticator app TOTP 2FA',
      });
    });
    res.json({ ok: true, recoveryCodes: recovery.plaintext });
  } catch (err) {
    next(err);
  }
});

router.post('/profile/sessions/:sessionId/revoke', async (req: AuthRequest, res, next) => {
  try {
    const sessionId = String(req.params.sessionId);
    const sess = await prisma.userSession.findFirst({
      where: { id: sessionId, userId: req.user!.id },
    });
    if (!sess) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    await prisma.userSession.update({
      where: { id: sessionId },
      data: { revokedAt: new Date() },
    });
    await writeAuditLog({
      req,
      actor: req.user,
      action: 'ADMIN_SESSION_REVOKE',
      targetType: 'USER_SESSION',
      targetId: sessionId,
      reason: 'Revoked single admin session',
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/profile/logout-all', async (req: AuthRequest, res, next) => {
  try {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: req.user!.id },
        data: { tokenVersion: { increment: 1 } },
      });
      await tx.userSession.updateMany({
        where: { userId: req.user!.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await writeAuditLog({
        req,
        tx,
        actor: req.user,
        action: 'ADMIN_LOGOUT_ALL_DEVICES',
        targetType: 'ADMIN_USER',
        targetId: req.user!.id,
        reason: 'Signed out all active admin sessions',
      });
    });
    res.json({ ok: true, message: 'All active admin sessions revoked.' });
  } catch (err) {
    next(err);
  }
});

// ===================== PHASE 11: ORGANIZER PAYOUTS & RECONCILIATION =====================

router.get('/payouts', requirePermission(ADMIN_PERMISSIONS.VIEW_PAYMENTS), async (req, res, next) => {
  try {
    const range = typeof req.query.range === 'string' ? req.query.range : '30d';
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    const report = await getFinanceLedgerAndTaxReports({ range, from, to });
    res.json({ ...report, razorpayXConfigured: isRazorpayXConfigured() });
  } catch (err) {
    next(err);
  }
});

router.get('/payouts/preview', requirePermission(ADMIN_PERMISSIONS.MANAGE_PAYOUTS), async (_req, res, next) => {
  try {
    const preview = await previewPayoutRun();
    res.json(preview);
  } catch (err) {
    next(err);
  }
});

router.get(
  '/payouts/organizer/:orgUserId',
  requirePermission(ADMIN_PERMISSIONS.VIEW_PAYMENTS),
  async (req, res, next) => {
    try {
      const summary = await getOrganizerPayableSummary(String(req.params.orgUserId));
      if (!summary) {
        res.status(404).json({ error: 'Organizer not found' });
        return;
      }
      res.json({ payableBreakdown: summary });
    } catch (err) {
      next(err);
    }
  }
);

router.post('/payouts/batch/create', requirePermission(ADMIN_PERMISSIONS.MANAGE_PAYOUTS), async (req: AuthRequest, res, next) => {
  try {
    const { periodLabel, reason } = req.body;
    if (!periodLabel || !String(periodLabel).trim()) {
      res.status(400).json({ error: 'periodLabel is required for payout run' });
      return;
    }
    if (!reason || !String(reason).trim()) {
      res.status(400).json({ error: 'An audit reason is required to initiate a payout batch run' });
      return;
    }
    const outcome = await createPayoutBatchRun({
      req,
      actor: req.user!,
      periodLabel: String(periodLabel).trim(),
      reason: String(reason).trim(),
    });
    if (outcome.status !== 201) {
      res.status(outcome.status).json({ error: 'error' in outcome ? outcome.error : 'Batch create failed' });
      return;
    }
    res.status(201).json(outcome);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/payouts/batch/:batchId/execute',
  requirePermission(ADMIN_PERMISSIONS.APPROVE_PAYOUT_RUN),
  async (req: AuthRequest, res, next) => {
    try {
      const batchId = String(req.params.batchId);
      const { reason } = req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'An audit reason is required to approve and execute a payout run' });
        return;
      }
      const outcome = await approveAndExecutePayoutBatch({
        req,
        actor: req.user!,
        batchId,
        reason: String(reason).trim(),
      });
      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: 'error' in outcome ? outcome.error : 'Batch execution failed' });
        return;
      }
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/payouts/batch/:batchId/bank-file',
  requirePermission(ADMIN_PERMISSIONS.APPROVE_PAYOUT_RUN),
  async (req: AuthRequest, res, next) => {
    try {
      const batchId = String(req.params.batchId);
      const payouts = await prisma.payout.findMany({
        where: { batchId },
        include: { organizer: true },
      });
      if (payouts.length === 0) {
        res.status(404).json({ error: 'Batch not found' });
        return;
      }
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const headers = ['Payout Ref', 'Beneficiary Name', 'Bank Name', 'IFSC', 'Account Number', 'Amount INR', 'Period'];
      const rows = payouts.map((p) =>
        [
          p.payoutRef,
          p.organizer.bankHolderName || p.organizer.legalName,
          p.organizer.bankName || '',
          p.organizer.ifsc || '',
          p.organizer.bankAccountNumber || (p.organizer.bankAccountLast4 ? `XXXX${p.organizer.bankAccountLast4}` : ''),
          p.amountInr,
          p.periodLabel,
        ]
          .map(esc)
          .join(',')
      );
      await writeAuditLog({
        req,
        actor: req.user,
        action: 'PAYOUT_BANK_FILE_EXPORT',
        targetType: 'PAYOUT_BATCH',
        targetId: batchId,
        after: { count: payouts.length },
        reason: 'Exported NEFT/IMPS manual bank transfer CSV',
      });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="bank-transfer-${batchId}.csv"`);
      res.send([headers.map(esc).join(','), ...rows].join('\r\n'));
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/payouts/tax-export',
  requirePermission(ADMIN_PERMISSIONS.VIEW_PAYMENTS),
  requirePermission(ADMIN_PERMISSIONS.EXPORT_REPORTS),
  async (req: AuthRequest, res, next) => {
    try {
      const range = typeof req.query.range === 'string' ? req.query.range : '30d';
      const report = await getFinanceLedgerAndTaxReports({ range });
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const rows = [
        esc(report.taxDisclaimer),
        ['Organizer', 'Legal Name', 'PAN (Masked)', 'GSTIN (Masked)', 'Gross Sales INR', 'Commission INR', 'GST on Commission INR', 'Buyer Conv GST INR', 'TDS Deducted INR']
          .map(esc)
          .join(','),
        ...report.taxSummaries.map((t) =>
          [
            t.organizerName,
            t.legalName,
            t.panMasked,
            t.gstinMasked,
            t.grossSalesInr,
            t.commissionInr,
            t.gstOnCommissionInr,
            t.buyerConvenienceGstInr,
            t.tdsDeductedInr,
          ]
            .map(esc)
            .join(',')
        ),
      ];
      await writeAuditLog({
        req,
        actor: req.user,
        action: 'TAX_SUMMARY_EXPORT_CSV',
        targetType: 'PAYOUT',
        after: { range, rows: report.taxSummaries.length },
        reason: 'Exported GST & TDS CA summary CSV',
      });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="event-ghuru-gst-tds-summary.csv"');
      res.send(rows.join('\r\n'));
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payouts/:payoutId/hold',
  requirePermission(ADMIN_PERMISSIONS.MANAGE_PAYOUTS),
  async (req: AuthRequest, res, next) => {
    try {
      const payoutId = String(req.params.payoutId);
      const { reason } = req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'A mandatory hold reason is required' });
        return;
      }
      const existing = await prisma.payout.findUnique({ where: { id: payoutId } });
      if (!existing) {
        res.status(404).json({ error: 'Payout not found' });
        return;
      }
      if (existing.status === 'PAID') {
        res.status(409).json({ error: 'Cannot place an already PAID payout on hold' });
        return;
      }
      const updated = await prisma.$transaction(async (tx) => {
        const p = await tx.payout.update({
          where: { id: payoutId },
          data: { status: 'ON_HOLD', holdReason: String(reason).trim() },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: 'PAYOUT_HOLD',
          targetType: 'PAYOUT',
          targetId: payoutId,
          before: { status: existing.status },
          after: { status: 'ON_HOLD', holdReason: p.holdReason },
          reason: String(reason).trim(),
        });
        return p;
      });
      res.json({ payout: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payouts/:payoutId/release',
  requirePermission(ADMIN_PERMISSIONS.APPROVE_PAYOUT_RUN),
  async (req: AuthRequest, res, next) => {
    try {
      const payoutId = String(req.params.payoutId);
      const { reason } = req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'An approval reason is required to release a held payout' });
        return;
      }
      const existing = await prisma.payout.findUnique({ where: { id: payoutId } });
      if (!existing || existing.status !== 'ON_HOLD') {
        res.status(400).json({ error: 'Payout is not currently ON_HOLD' });
        return;
      }
      const updated = await prisma.$transaction(async (tx) => {
        const p = await tx.payout.update({
          where: { id: payoutId },
          data: {
            status: 'SCHEDULED',
            holdReason: null,
            releasedByName: req.user?.name || 'Admin',
            releasedAt: new Date(),
          },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: 'PAYOUT_HOLD_RELEASE',
          targetType: 'PAYOUT',
          targetId: payoutId,
          before: { status: existing.status, holdReason: existing.holdReason },
          after: { status: 'SCHEDULED' },
          reason: String(reason).trim(),
        });
        return p;
      });
      res.json({ payout: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payouts/:payoutId/confirm-utr',
  requirePermission(ADMIN_PERMISSIONS.APPROVE_PAYOUT_RUN),
  async (req: AuthRequest, res, next) => {
    try {
      const payoutId = String(req.params.payoutId);
      const { utr, reason } = req.body;
      if (!utr || !String(utr).trim() || !reason || !String(reason).trim()) {
        res.status(400).json({ error: 'Bank UTR reference and audit reason are required' });
        return;
      }
      const existing = await prisma.payout.findUnique({
        where: { id: payoutId },
        include: { organizer: true },
      });
      if (!existing) {
        res.status(404).json({ error: 'Payout not found' });
        return;
      }
      if (existing.status === 'PAID') {
        res.status(409).json({ error: 'Payout is already marked PAID; double-confirmation blocked.' });
        return;
      }
      const updated = await prisma.$transaction(async (tx) => {
        const p = await tx.payout.update({
          where: { id: payoutId },
          data: {
            status: 'PAID',
            utr: String(utr).trim(),
            settledAt: new Date(),
          },
        });
        await writeAuditLog({
          req,
          tx,
          actor: req.user,
          action: 'PAYOUT_CONFIRM_UTR',
          targetType: 'PAYOUT',
          targetId: payoutId,
          before: { status: existing.status },
          after: { status: 'PAID', utr: p.utr },
          reason: String(reason).trim(),
        });
        return p;
      });
      await prisma.notification.create({
        data: {
          userPgId: existing.organizer.userId,
          roleScope: 'ORGANIZER',
          type: 'PAYOUT',
          title: `Payout Credited: ₹${existing.amountInr.toLocaleString('en-IN')}`,
          message: `${existing.payoutRef} settled via UTR ${updated.utr}.`,
          actionLabel: 'View Statement',
          link: '/organizer/payouts',
        },
      }).catch(() => {});
      res.json({ payout: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payouts/:payoutId/retry',
  requirePermission(ADMIN_PERMISSIONS.APPROVE_PAYOUT_RUN),
  async (req: AuthRequest, res, next) => {
    try {
      const payoutId = String(req.params.payoutId);
      const { reason } = req.body;
      if (!reason || !String(reason).trim()) {
        res.status(400).json({ error: 'An audit reason is required to retry a failed payout' });
        return;
      }
      const existing = await prisma.payout.findUnique({ where: { id: payoutId } });
      if (!existing) {
        res.status(404).json({ error: 'Payout not found' });
        return;
      }
      // Strict anti-double-pay guard
      if (existing.status === 'PAID' || existing.status === 'PROCESSING' || Boolean(existing.utr)) {
        res.status(409).json({
          error: 'Double-pay protection: Payout is already PAID, PROCESSING, or already has a bank UTR.',
        });
        return;
      }
      if (existing.status !== 'FAILED') {
        res.status(400).json({ error: 'Only FAILED payouts may be retried.' });
        return;
      }

      const retryKey = `eg_pay_retry_${existing.id}_${Date.now()}`;
      let nextStatus: 'PROCESSING' | 'PAID' | 'FAILED' = 'PROCESSING';
      let utr: string | null = null;
      let failureReason: string | null = null;
      const mode = isRazorpayXConfigured() ? 'RAZORPAYX' : 'MANUAL_BANK_FILE';

      if (isRazorpayXConfigured()) {
        const gw = await createRazorpayXPayout({
          amountInr: existing.amountInr,
          idempotencyKey: retryKey,
          referenceId: existing.payoutRef,
          narration: `Retry ${existing.payoutRef}`,
        });
        if (!gw.ok) {
          nextStatus = 'FAILED';
          failureReason = gw.error || 'RazorpayX retry failed';
        } else {
          utr = gw.utr ?? null;
          nextStatus = gw.status === 'processed' ? 'PAID' : 'PROCESSING';
        }
      }

      const updated = await prisma.payout.update({
        where: { id: payoutId },
        data: {
          status: nextStatus,
          transferMode: mode,
          idempotencyKey: retryKey,
          utr,
          failureReason,
          ...(nextStatus === 'PAID' ? { settledAt: new Date() } : {}),
        },
      });
      await writeAuditLog({
        req,
        actor: req.user,
        action: 'PAYOUT_RETRY',
        targetType: 'PAYOUT',
        targetId: payoutId,
        before: { status: existing.status },
        after: { status: updated.status, mode },
        reason: String(reason).trim(),
      });
      res.json({ payout: updated });
    } catch (err) {
      next(err);
    }
  }
);

// ===================== PHASE 12: REPORT BUILDER, SCHEDULED REPORTS & SAVED VIEWS =====================

router.get('/reports/definitions', requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD), (req: AuthRequest, res) => {
  res.json({
    definitions: Object.values(REPORT_DEFINITIONS),
    emailProvider: getEmailProviderStatus(),
    canExport: hasAdminPermission(req.user, ADMIN_PERMISSIONS.EXPORT_REPORTS),
    canRevealPii: hasAdminPermission(req.user, ADMIN_PERMISSIONS.REVEAL_PII),
  });
});

router.post(
  '/reports/preview',
  requirePermission(ADMIN_PERMISSIONS.EXPORT_REPORTS),
  async (req: AuthRequest, res, next) => {
    try {
      const { reportType, filters = {}, columns, unmaskPii = false } = req.body as {
        reportType?: ReportType;
        filters?: ReportFilters;
        columns?: string[];
        unmaskPii?: boolean;
      };
      if (!reportType || !REPORT_DEFINITIONS[reportType]) {
        res.status(400).json({ error: 'Valid reportType is required' });
        return;
      }
      if (unmaskPii && !hasAdminPermission(req.user, ADMIN_PERMISSIONS.REVEAL_PII)) {
        res.status(403).json({ error: 'Missing REVEAL_PII permission to preview unmasked customer/tax PII' });
        return;
      }

      const dataset = await generateReportDataset({
        reportType,
        filters,
        columns,
        includePii: Boolean(unmaskPii),
      });

      if (unmaskPii) {
        await writeAuditLog({
          req,
          actor: req.user,
          action: 'REPORT_PREVIEW_UNMASK_PII',
          targetType: 'REPORT',
          targetId: reportType,
          after: { filters, rowCount: dataset.rows.length },
          reason: 'Previewed report with unmasked PII',
        });
      }

      res.json({
        definition: dataset.definition,
        headers: dataset.headers,
        rows: dataset.rows.slice(0, 200),
        totalRowCount: dataset.rows.length,
        totals: dataset.totals,
        piiMasked: !unmaskPii,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/reports/export',
  requirePermission(ADMIN_PERMISSIONS.EXPORT_REPORTS),
  async (req: AuthRequest, res, next) => {
    try {
      const {
        reportType,
        format = 'csv',
        filters = {},
        columns = [],
        unmaskPii = false,
        background = false,
      } = req.body as {
        reportType?: ReportType;
        format?: 'csv' | 'xlsx' | 'pdf';
        filters?: ReportFilters;
        columns?: string[];
        unmaskPii?: boolean;
        background?: boolean;
      };
      if (!reportType || !REPORT_DEFINITIONS[reportType]) {
        res.status(400).json({ error: 'Valid reportType is required' });
        return;
      }
      if (!['csv', 'xlsx', 'pdf'].includes(format)) {
        res.status(400).json({ error: 'format must be csv, xlsx, or pdf' });
        return;
      }
      if (unmaskPii && !hasAdminPermission(req.user, ADMIN_PERMISSIONS.REVEAL_PII)) {
        res.status(403).json({ error: 'Missing REVEAL_PII permission to export unmasked PII' });
        return;
      }

      if (background) {
        const job = await enqueueExportJob({
          req,
          actor: req.user!,
          reportType,
          format,
          filters,
          columns,
          includePii: Boolean(unmaskPii),
        });
        res.status(202).json({ queued: true, job });
        return;
      }

      const dataset = await generateReportDataset({
        reportType,
        filters,
        columns,
        includePii: Boolean(unmaskPii),
      });

      // Automatically promote large exports (> 500 rows) to async background job
      if (dataset.rows.length > 500) {
        const job = await enqueueExportJob({
          req,
          actor: req.user!,
          reportType,
          format,
          filters,
          columns,
          includePii: Boolean(unmaskPii),
        });
        res.status(202).json({
          queued: true,
          message: 'Large export promoted to background job; notification will arrive when ready.',
          job,
        });
        return;
      }

      const rendered = renderReportBuffer({
        reportType,
        format,
        headers: dataset.headers,
        rows: dataset.rows,
        totals: dataset.totals,
        filters,
      });

      await writeAuditLog({
        req,
        actor: req.user,
        action: unmaskPii ? 'REPORT_EXPORT_SYNC_UNMASKED_PII' : 'REPORT_EXPORT_SYNC',
        targetType: 'REPORT',
        targetId: reportType,
        after: { format, rowCount: dataset.rows.length, filters, unmaskPii },
        reason: `Exported ${reportType} as ${format.toUpperCase()}`,
      });

      res.setHeader('Content-Type', rendered.mimeType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="event-ghuru-${reportType}-${Date.now()}.${rendered.extension}"`
      );
      res.send(rendered.buffer);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/reports/jobs',
  requirePermission(ADMIN_PERMISSIONS.EXPORT_REPORTS),
  async (_req, res, next) => {
    try {
      const jobs = await prisma.exportJob.findMany({
        select: {
          id: true,
          jobId: true,
          reportType: true,
          format: true,
          filters: true,
          columns: true,
          includePii: true,
          status: true,
          rowCount: true,
          fileName: true,
          mimeType: true,
          downloadToken: true,
          expiresAt: true,
          requestedById: true,
          requestedByEmail: true,
          errorMessage: true,
          createdAt: true,
          completedAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 40,
      });
      res.json({ jobs: withMongoIds(jobs) });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/reports/jobs/:jobId/download',
  requirePermission(ADMIN_PERMISSIONS.EXPORT_REPORTS),
  async (req: AuthRequest, res, next) => {
    try {
      const jobId = String(req.params.jobId);
      const token = typeof req.query.token === 'string' ? req.query.token : '';
      const job = await prisma.exportJob.findUnique({ where: { jobId } });
      if (!job) {
        res.status(404).json({ error: 'Export job not found' });
        return;
      }
      if (!token || token !== job.downloadToken) {
        res.status(403).json({ error: 'Invalid export download token' });
        return;
      }
      if (new Date(job.expiresAt).getTime() < Date.now()) {
        res.status(410).json({ error: 'Expiring export download link has expired; please regenerate.' });
        return;
      }
      if (job.status !== 'COMPLETED' || !job.fileBase64) {
        res.status(409).json({ error: `Export job is not ready (status=${job.status})` });
        return;
      }

      await writeAuditLog({
        req,
        actor: req.user,
        action: 'REPORT_JOB_DOWNLOAD',
        targetType: 'EXPORT_JOB',
        targetId: job.jobId,
        after: { reportType: job.reportType, format: job.format },
        reason: 'Downloaded expiring background export file',
      });

      const buf = Buffer.from(job.fileBase64, 'base64');
      res.setHeader('Content-Type', job.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${job.fileName}"`);
      res.send(buf);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/reports/schedules',
  requirePermission(ADMIN_PERMISSIONS.EXPORT_REPORTS),
  async (_req, res, next) => {
    try {
      const schedules = withMongoIds(
        await prisma.scheduledReport.findMany({ orderBy: { createdAt: 'desc' } })
      );
      res.json({ schedules, emailProvider: getEmailProviderStatus() });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/reports/schedules',
  requirePermission(ADMIN_PERMISSIONS.EXPORT_REPORTS),
  async (req: AuthRequest, res, next) => {
    try {
      const { name, reportType, format = 'csv', frequency = 'DAILY', hourIst = 8, recipients, filters = {}, columns = [] } =
        req.body as {
          name?: string;
          reportType?: ReportType;
          format?: 'csv' | 'xlsx' | 'pdf';
          frequency?: 'DAILY' | 'WEEKLY' | 'MONTHLY';
          hourIst?: number;
          recipients?: string[];
          filters?: ReportFilters;
          columns?: string[];
        };
      if (!name || !String(name).trim() || !reportType || !REPORT_DEFINITIONS[reportType]) {
        res.status(400).json({ error: 'Valid schedule name and reportType are required' });
        return;
      }
      const cleanEmails = (Array.isArray(recipients) ? recipients : [])
        .map((e) => String(e).trim())
        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
      if (cleanEmails.length === 0) {
        res.status(400).json({ error: 'At least one valid admin recipient email is required' });
        return;
      }

      const sched = withMongoId(
        await prisma.scheduledReport.create({
          data: {
            name: String(name).trim(),
            reportType,
            format,
            frequency,
            hourIst: Math.max(0, Math.min(23, Number(hourIst) || 8)),
            recipients: cleanEmails,
            filters: filters as Prisma.InputJsonValue,
            columns,
            enabled: true,
            nextRunAt: computeNextRunAt(frequency, Number(hourIst) || 8),
            createdById: req.user!.id,
            createdByEmail: req.user!.email,
          },
        })
      );

      await writeAuditLog({
        req,
        actor: req.user,
        action: 'SCHEDULED_REPORT_CREATE',
        targetType: 'SCHEDULED_REPORT',
        targetId: String(sched._id),
        after: { name: sched.name, reportType, frequency, recipients: cleanEmails },
        reason: 'Created scheduled admin report',
      });

      res.status(201).json({ schedule: sched });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/reports/schedules/:id/toggle',
  requirePermission(ADMIN_PERMISSIONS.EXPORT_REPORTS),
  async (req: AuthRequest, res, next) => {
    try {
      const existingSched = await prisma.scheduledReport.findUnique({ where: { id: String(req.params.id) } });
      if (!existingSched) {
        res.status(404).json({ error: 'Scheduled report not found' });
        return;
      }
      const sched = withMongoId(
        await prisma.scheduledReport.update({
          where: { id: existingSched.id },
          data: { enabled: !existingSched.enabled },
        })
      );
      await writeAuditLog({
        req,
        actor: req.user,
        action: 'SCHEDULED_REPORT_TOGGLE',
        targetType: 'SCHEDULED_REPORT',
        targetId: String(sched._id),
        after: { enabled: sched.enabled },
        reason: `Toggled schedule ${sched.enabled ? 'ON' : 'OFF'}`,
      });
      res.json({ schedule: sched });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/reports/schedules/:id/run',
  requirePermission(ADMIN_PERMISSIONS.EXPORT_REPORTS),
  async (req: AuthRequest, res, next) => {
    try {
      const result = await runScheduledReportById(String(req.params.id));
      await writeAuditLog({
        req,
        actor: req.user,
        action: 'SCHEDULED_REPORT_RUN_NOW',
        targetType: 'SCHEDULED_REPORT',
        targetId: String(req.params.id),
        after: { ok: result.ok, totals: 'totals' in result ? result.totals : undefined },
        reason: 'Triggered scheduled report manually',
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/reports/schedules/:id',
  requirePermission(ADMIN_PERMISSIONS.EXPORT_REPORTS),
  async (req: AuthRequest, res, next) => {
    try {
      const existing = await prisma.scheduledReport.findUnique({ where: { id: String(req.params.id) } });
      if (!existing) {
        res.status(404).json({ error: 'Scheduled report not found' });
        return;
      }
      const removed = await prisma.scheduledReport.delete({ where: { id: existing.id } });
      await writeAuditLog({
        req,
        actor: req.user,
        action: 'SCHEDULED_REPORT_DELETE',
        targetType: 'SCHEDULED_REPORT',
        targetId: String(req.params.id),
        before: { name: removed.name },
        reason: 'Deleted scheduled report',
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/saved-views', requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD), async (req: AuthRequest, res, next) => {
  try {
    const moduleName = typeof req.query.module === 'string' ? req.query.module : undefined;
    const views = withMongoIds(
      await prisma.savedView.findMany({
        where: {
          ...(moduleName ? { module: moduleName } : {}),
          OR: [{ createdById: req.user!.id }, { isShared: true }],
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      })
    );
    res.json({ views });
  } catch (err) {
    next(err);
  }
});

router.post('/saved-views', requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD), async (req: AuthRequest, res, next) => {
  try {
    const { module, name, filters = {}, columns = [], isShared = false } = req.body as {
      module?: string;
      name?: string;
      filters?: Record<string, string>;
      columns?: string[];
      isShared?: boolean;
    };
    if (!module || !name || !String(name).trim()) {
      res.status(400).json({ error: 'module and name are required to save a view' });
      return;
    }
    const view = withMongoId(
      await prisma.savedView.create({
        data: {
          module: String(module).trim(),
          name: String(name).trim(),
          filters: filters as Prisma.InputJsonValue,
          columns,
          isShared: Boolean(isShared),
          createdById: req.user!.id,
          createdByEmail: req.user!.email,
        },
      })
    );
    await writeAuditLog({
      req,
      actor: req.user,
      action: 'SAVED_VIEW_CREATE',
      targetType: 'SAVED_VIEW',
      targetId: String(view._id),
      after: { module, name: view.name, isShared: view.isShared },
      reason: 'Saved admin filter view',
    });
    res.status(201).json({ view });
  } catch (err) {
    next(err);
  }
});

router.delete('/saved-views/:id', requirePermission(ADMIN_PERMISSIONS.VIEW_DASHBOARD), async (req: AuthRequest, res, next) => {
  try {
    const existing = await prisma.savedView.findUnique({ where: { id: String(req.params.id) } });
    if (!existing) {
      res.status(404).json({ error: 'Saved view not found' });
      return;
    }
    if (existing.createdById !== req.user!.id && req.user!.adminSubRole !== 'SUPER_ADMIN') {
      res.status(403).json({ error: 'Only the view creator or Super Admin can delete a saved view' });
      return;
    }
    await prisma.savedView.delete({ where: { id: existing.id } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
