import type { Request } from 'express';
import { prisma } from '../config/postgres.js';
import { ADMIN_PERMISSIONS } from '../constants/permissions.js';
import { hasAdminPermission, type AuthUser } from '../middleware/auth.js';
import { maskEmail, maskName } from '../utils/privacy.js';
import { writeAuditLog } from './auditLogService.js';
import { withMongoId, withMongoIds } from '../utils/prismaCompat.js';

export const STRIKE_POLICY = [
  { level: 'WARNING', label: 'Formal Warning', rule: '0 prior strikes — written notice & content correction required.' },
  { level: 'STRIKE_1', label: 'Strike 1', rule: 'Content removed/hidden + Trust score penalty logged.' },
  { level: 'STRIKE_2', label: 'Strike 2', rule: 'Featured organizer badge suspended + mandatory KYC/listing compliance check.' },
  { level: 'STRIKE_3_SUSPENSION', label: 'Strike 3 (Auto-Suspension)', rule: 'Account suspended; new event submissions & sales paused (existing valid tickets honoured).' },
];

const PROFANITY_AND_SPAM_PATTERNS: Array<{ code: string; label: string; regex: RegExp }> = [
  {
    code: 'EXTERNAL_LINK_SPAM',
    label: 'Contains external link / resale solicitation',
    regex: /\b(https?:\/\/|t\.me\/|wa\.me\/|whatsapp\.com|bit\.ly|telegram)\b/i,
  },
  {
    code: 'PHONE_OR_CONTACT_SOLICITATION',
    label: 'Contains phone number or WhatsApp contact',
    regex: /(\+91[\s-]?)?[6-9]\d{9}\b/i,
  },
  {
    code: 'ABUSIVE_LANGUAGE',
    label: 'Contains profanity or abusive language',
    regex: /\b(scam|fraudster|cheat|stupid|idiot|loser|crap|garbage|fuck|shit|bastard|bitch)\b/i,
  },
  {
    code: 'SPAM_REPEAT',
    label: 'Excessive promotional repetition / caps spam',
    regex: /(BUY NOW|DM FOR TICKETS|FREE PASSES|EARN MONEY){1,}/i,
  },
];

export function scanReviewTextForFlags(text: string): { flagged: boolean; reasons: string[] } {
  const reasons: string[] = [];
  for (const rule of PROFANITY_AND_SPAM_PATTERNS) {
    if (rule.regex.test(text)) {
      reasons.push(rule.label);
    }
  }
  return { flagged: reasons.length > 0, reasons };
}

export async function recalculateEventRating(eventId: string) {
  const published = await prisma.review.findMany({
    where: { eventId, moderationStatus: 'PUBLISHED' },
    select: { rating: true },
  });

  const count = published.length;
  const avg =
    count > 0
      ? Number((published.reduce((s, r) => s + Number(r.rating || 0), 0) / count).toFixed(1))
      : 0;

  await prisma.event
    .update({
      where: { id: eventId },
      data: { ratingCount: count, ratingAvg: avg },
    })
    .catch(() => {});
  return { ratingCount: count, ratingAvg: avg };
}

export function computeReporterStats(
  reports: Array<{ reporterPgId?: string | null; reporterName?: string; status: string }>
) {
  const stats = new Map<
    string,
    { total: number; dismissed: number; falseReportRatePct: number; repeatFalseReporter: boolean }
  >();
  for (const r of reports) {
    const key = r.reporterPgId || r.reporterName || 'anonymous';
    const cur = stats.get(key) || {
      total: 0,
      dismissed: 0,
      falseReportRatePct: 0,
      repeatFalseReporter: false,
    };
    cur.total += 1;
    if (r.status === 'DISMISSED') cur.dismissed += 1;
    stats.set(key, cur);
  }
  for (const [key, val] of stats.entries()) {
    const rate = val.total > 0 ? Math.round((val.dismissed / val.total) * 100) : 0;
    val.falseReportRatePct = rate;
    val.repeatFalseReporter = val.dismissed >= 3 && rate >= 60;
    stats.set(key, val);
  }
  return stats;
}

export interface ModerationQueueFilters {
  q?: string;
  targetType?: string;
  severity?: string;
  status?: string;
  city?: string;
  category?: string;
  minAgeHours?: number;
  sort?: string;
  page?: number;
  limit?: number;
}

export async function queryModerationQueue(filters: ModerationQueueFilters) {
  const page = Math.max(1, filters.page || 1);
  const limit = Math.min(50, Math.max(1, filters.limit || 20));

  const query: Record<string, unknown> = {};
  if (
    filters.targetType &&
    filters.targetType !== 'ALL' &&
    ['EVENT', 'REVIEW', 'ORGANIZER', 'USER', 'IMAGE'].includes(filters.targetType)
  ) {
    query.targetType = filters.targetType;
  }
  if (filters.severity && filters.severity !== 'ALL' && ['HIGH', 'MEDIUM', 'LOW'].includes(filters.severity)) {
    query.severity = filters.severity;
  }
  if (
    filters.status &&
    filters.status !== 'ALL' &&
    ['OPEN', 'ESCALATED', 'RESOLVED', 'DISMISSED', 'APPEALED'].includes(filters.status)
  ) {
    query.status = filters.status;
  }
  if (filters.city && filters.city !== 'All') query.city = filters.city;
  if (filters.category && filters.category !== 'All') query.category = filters.category;

  const [allReportsForStats, matchedReports, reviews, openCount, escalatedCount, appealedCount] =
    await Promise.all([
      prisma.moderationReport.findMany({
        select: { targetType: true, targetId: true, status: true, reporterPgId: true, reporterName: true },
      }),
      prisma.moderationReport.findMany({ where: query }).then(withMongoIds),
      prisma.review
        .findMany({
          where: { moderationStatus: { in: ['FLAGGED', 'PUBLISHED', 'REMOVED'] } },
          orderBy: { createdAt: 'desc' },
          take: 40,
        })
        .then(withMongoIds),
      prisma.moderationReport.count({ where: { status: 'OPEN' } }),
      prisma.moderationReport.count({ where: { status: 'ESCALATED' } }),
      prisma.moderationReport.count({ where: { status: 'APPEALED' } }),
    ]);

  const reporterStats = computeReporterStats(allReportsForStats);
  const groupCountMap = new Map<string, number>();
  for (const r of allReportsForStats) {
    const gk = `${r.targetType}:${r.targetId}`;
    groupCountMap.set(gk, (groupCountMap.get(gk) || 0) + 1);
  }

  const nowMs = Date.now();
  const severityWeight: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

  let enriched = matchedReports
    .map((rep) => {
      const createdMs = new Date((rep as { createdAt?: Date }).createdAt || nowMs).getTime();
      const ageHours = Math.max(0, Math.round((nowMs - createdMs) / 3600000));
      const slaSeverity = ageHours >= 24 ? 'CRITICAL' : ageHours >= 4 ? 'AGEING' : 'NORMAL';
      const rKey = rep.reporterPgId || rep.reporterName || 'anonymous';
      const rHist = reporterStats.get(rKey) || {
        total: 1,
        dismissed: 0,
        falseReportRatePct: 0,
        repeatFalseReporter: false,
      };
      const gk = `${rep.targetType}:${rep.targetId}`;
      return {
        ...rep,
        ageHours,
        slaSeverity,
        duplicateCount: groupCountMap.get(gk) || 1,
        reporterHistory: rHist,
      };
    })
    .filter((r) => {
      if (
        filters.minAgeHours !== undefined &&
        !Number.isNaN(filters.minAgeHours) &&
        r.ageHours < filters.minAgeHours
      ) {
        return false;
      }
      if (filters.q && filters.q.trim()) {
        const hay = `${r._id} ${r.targetTitle} ${r.organizerName || ''} ${r.reason} ${r.details || ''} ${r.reporterName || ''}`.toLowerCase();
        if (!hay.includes(filters.q.trim().toLowerCase())) return false;
      }
      return true;
    });

  if (filters.sort === 'oldest') {
    enriched.sort((a, b) => b.ageHours - a.ageHours);
  } else if (filters.sort === 'severity') {
    enriched.sort(
      (a, b) =>
        (severityWeight[a.severity] ?? 9) - (severityWeight[b.severity] ?? 9) ||
        b.ageHours - a.ageHours
    );
  } else {
    enriched.sort((a, b) => a.ageHours - b.ageHours);
  }

  const total = enriched.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const paged = enriched.slice((page - 1) * limit, page * limit);

  return {
    reports: paged,
    reviews,
    total,
    page,
    limit,
    totalPages,
    counts: {
      open: openCount,
      escalated: escalatedCount,
      appealed: appealedCount,
      flaggedReviews: reviews.filter((r) => r.moderationStatus === 'FLAGGED').length,
    },
    strikePolicy: STRIKE_POLICY,
  };
}

export async function getModerationCaseDetail(reportId: string) {
  const rawReport = await prisma.moderationReport.findUnique({ where: { id: reportId } });
  if (!rawReport) return null;
  const report = withMongoId(rawReport);

  const [groupedReports, allReporterReports] = await Promise.all([
    prisma.moderationReport
      .findMany({
        where: { targetType: report.targetType, targetId: report.targetId },
        orderBy: { createdAt: 'desc' },
      })
      .then(withMongoIds),
    prisma.moderationReport.findMany({
      where: {
        OR: [
          ...(report.reporterPgId ? [{ reporterPgId: report.reporterPgId }] : []),
          { reporterName: report.reporterName },
        ],
      },
      select: { reporterPgId: true, reporterName: true, status: true },
    }),
  ]);

  const reporterStats = computeReporterStats(allReporterReports);
  const rKey = report.reporterPgId || report.reporterName || 'anonymous';
  const reporterHistory = reporterStats.get(rKey) || {
    total: 1,
    dismissed: 0,
    falseReportRatePct: 0,
    repeatFalseReporter: false,
  };

  let targetContent: Record<string, unknown> | null = null;
  let context: Record<string, unknown> = {};
  let priorStrikes: Array<Record<string, unknown>> = [];

  if (report.targetType === 'EVENT' || report.targetType === 'IMAGE') {
    const ev = await prisma.event.findUnique({ where: { id: report.targetId } });
    if (ev) {
      targetContent = {
        kind: report.targetType,
        id: ev.id,
        title: ev.title,
        description: ev.description,
        coverImage: ev.coverImage,
        galleryImages: ev.galleryImages,
        status: ev.status,
        imageModerationStatus: ev.imageModerationStatus,
        city: ev.city,
        category: ev.category,
        venueName: ev.venueName,
        organizerPgId: ev.organizerPgId,
        organizerName: ev.organizerName,
        ratingAvg: ev.ratingAvg,
        ratingCount: ev.ratingCount,
      };
      const [bookingsCount, orgProfile, orgStrikes] = await Promise.all([
        prisma.booking.count({ where: { eventMongoId: ev.id, status: 'CONFIRMED' } }),
        ev.organizerPgId
          ? prisma.organizerProfile.findUnique({
              where: { userId: ev.organizerPgId },
              select: { id: true, brandName: true, kycStatus: true, status: true },
            })
          : Promise.resolve(null),
        prisma.moderationStrike
          .findMany({
            where: {
              subjectType: 'ORGANIZER',
              subjectId: ev.organizerPgId || report.organizerName,
            },
            orderBy: { createdAt: 'desc' },
          })
          .then(withMongoIds),
      ]);
      priorStrikes = orgStrikes;
      context = {
        confirmedBookingsCount: bookingsCount,
        organizerProfile: orgProfile,
      };
    }
  } else if (report.targetType === 'REVIEW') {
    const rev = await prisma.review.findUnique({ where: { id: report.targetId } });
    if (rev) {
      targetContent = {
        kind: 'REVIEW',
        id: rev.id,
        eventId: rev.eventId,
        eventTitle: rev.eventTitle,
        userName: rev.userName,
        userPgId: rev.userPgId,
        rating: rev.rating,
        title: rev.title,
        comment: rev.comment,
        organizerReply: rev.organizerReply,
        organizerReplyHidden: rev.organizerReplyHidden,
        moderationStatus: rev.moderationStatus,
        autoFlagReasons: rev.autoFlagReasons,
        verifiedBookingId: rev.verifiedBookingId,
      };
      priorStrikes = withMongoIds(
        await prisma.moderationStrike.findMany({
          where: { subjectType: 'USER', subjectId: rev.userPgId },
          orderBy: { createdAt: 'desc' },
        })
      );
    }
  } else if (report.targetType === 'ORGANIZER') {
    const org = await prisma.organizerProfile.findFirst({
      where: { OR: [{ id: report.targetId }, { userId: report.targetId }] },
      include: { user: { select: { name: true, email: true } } },
    });
    if (org) {
      targetContent = {
        kind: 'ORGANIZER',
        id: org.id,
        userId: org.userId,
        brandName: org.brandName,
        legalName: org.legalName,
        city: org.city,
        kycStatus: org.kycStatus,
        status: org.status,
        ownerEmail: maskEmail(org.user.email),
      };
      priorStrikes = withMongoIds(
        await prisma.moderationStrike.findMany({
          where: { subjectType: 'ORGANIZER', subjectId: org.userId },
          orderBy: { createdAt: 'desc' },
        })
      );
    }
  } else if (report.targetType === 'USER') {
    const u = await prisma.user.findUnique({
      where: { id: report.targetId },
      select: { id: true, name: true, email: true, city: true, status: true, role: true },
    });
    if (u) {
      targetContent = {
        kind: 'USER',
        id: u.id,
        name: maskName(u.name),
        email: maskEmail(u.email),
        city: u.city,
        status: u.status,
      };
      priorStrikes = withMongoIds(
        await prisma.moderationStrike.findMany({
          where: { subjectType: 'USER', subjectId: u.id },
          orderBy: { createdAt: 'desc' },
        })
      );
    }
  }

  return {
    report,
    groupedReports,
    duplicateCount: groupedReports.length,
    reporterHistory,
    targetContent,
    context,
    priorStrikes,
    strikePolicy: STRIKE_POLICY,
  };
}

export async function executeModerationAction(params: {
  req: Request;
  actor: AuthUser;
  reportId: string;
  action:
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
    | 'ESCALATE';
  reason: string;
  hideOrganizerReply?: boolean;
}) {
  const { req, actor, reportId, action } = params;
  const cleanReason = params.reason.trim();
  if (!cleanReason) {
    return { status: 400, error: 'A moderation reason is required for audit & notification.' };
  }

  const report = await prisma.moderationReport.findUnique({ where: { id: reportId } });
  if (!report) {
    return { status: 404, error: 'Moderation report not found' };
  }

  let subjectType: 'ORGANIZER' | 'USER' = 'ORGANIZER';
  let subjectId: string | null = report.targetOwnerId || null;
  let subjectName = report.organizerName || report.targetTitle;
  let confirmedHoldersNotified = 0;

  if (action === 'HIDE_REVIEW' || action === 'RESTORE_REVIEW') {
    const rev = await prisma.review.findUnique({ where: { id: report.targetId } });
    if (!rev) return { status: 404, error: 'Target review not found' };

    subjectType = 'USER';
    subjectId = rev.userPgId;
    subjectName = rev.userName;
    await prisma.review.update({
      where: { id: rev.id },
      data: {
        moderationStatus: action === 'HIDE_REVIEW' ? 'REMOVED' : 'PUBLISHED',
        ...(typeof params.hideOrganizerReply === 'boolean'
          ? { organizerReplyHidden: params.hideOrganizerReply }
          : action === 'RESTORE_REVIEW'
            ? { organizerReplyHidden: false }
            : {}),
        moderatedBy: actor.name,
        moderatedAt: new Date(),
        moderationNote: cleanReason,
      },
    });
    await recalculateEventRating(rev.eventId);
  } else if (action === 'UNPUBLISH_EVENT' || action === 'RESTORE_EVENT') {
    const ev = await prisma.event.findUnique({ where: { id: report.targetId } });
    if (!ev) return { status: 404, error: 'Target event not found' };

    subjectType = 'ORGANIZER';
    subjectId = ev.organizerPgId;
    subjectName = ev.organizerName;

    if (action === 'UNPUBLISH_EVENT') {
      await prisma.event.update({
        where: { id: ev.id },
        data: { status: 'FLAGGED', approvalNotes: `Hidden by Trust & Safety: ${cleanReason}` },
      });

      const confirmedBookings = await prisma.booking.findMany({
        where: { eventMongoId: ev.id, status: 'CONFIRMED', userId: { not: null } },
        select: { userId: true, bookingCode: true },
      });
      const notifiedUsers = new Set<string>();
      for (const b of confirmedBookings) {
        if (b.userId && !notifiedUsers.has(b.userId)) {
          notifiedUsers.add(b.userId);
          await prisma.notification.create({
            data: {
              userPgId: b.userId,
              roleScope: 'USER',
              type: 'SYSTEM',
              title: `Important Update on ${ev.title}`,
              message: `Ticket sales for ${ev.title} are paused under review (${cleanReason}). Your existing paid booking (${b.bookingCode}) remains valid, or you may request a full policy refund in My Bookings.`,
              actionLabel: 'My Bookings',
              link: '/my-bookings',
            },
          });
        }
      }
      confirmedHoldersNotified = notifiedUsers.size;
    } else {
      await prisma.event.update({ where: { id: ev.id }, data: { status: 'LIVE' } });
    }
  } else if (action === 'REMOVE_IMAGE') {
    const ev = await prisma.event.findUnique({ where: { id: report.targetId } });
    if (!ev) return { status: 404, error: 'Target event for image moderation not found' };
    subjectType = 'ORGANIZER';
    subjectId = ev.organizerPgId;
    subjectName = ev.organizerName;
    await prisma.event.update({
      where: { id: ev.id },
      data: { imageModerationStatus: 'FLAGGED', galleryImages: [] },
    });
  } else if (action === 'WARN' || action === 'ISSUE_STRIKE' || action === 'SUSPEND') {
    if (report.targetType === 'REVIEW' || report.targetType === 'USER') {
      subjectType = 'USER';
      if (!subjectId) {
        if (report.targetType === 'USER') subjectId = report.targetId;
        else {
          const rev = await prisma.review.findUnique({
            where: { id: report.targetId },
            select: { userPgId: true, userName: true },
          });
          if (rev) {
            subjectId = rev.userPgId;
            subjectName = rev.userName;
          }
        }
      }
    } else {
      subjectType = 'ORGANIZER';
      if (!subjectId) {
        const ev = await prisma.event.findUnique({
          where: { id: report.targetId },
          select: { organizerPgId: true, organizerName: true },
        });
        if (ev) {
          subjectId = ev.organizerPgId;
          subjectName = ev.organizerName;
        }
      }
      if (!subjectId && report.targetType === 'ORGANIZER') {
        const org = await prisma.organizerProfile.findFirst({
          where: { OR: [{ id: report.targetId }, { userId: report.targetId }] },
          select: { userId: true, brandName: true },
        });
        if (org) {
          subjectId = org.userId;
          subjectName = org.brandName;
        }
      }
    }

    if (!subjectId) {
      return { status: 400, error: 'Could not determine affected organizer/user account ID for strike/suspension.' };
    }

    const existingStrikesCount = await prisma.moderationStrike.count({
      where: {
        subjectType,
        subjectId,
        appealStatus: { not: 'APPROVED_RESTORED' },
      },
    });

    const strikeLevel =
      action === 'WARN'
        ? 'WARNING'
        : action === 'SUSPEND' || existingStrikesCount >= 2
          ? 'STRIKE_3_SUSPENSION'
          : existingStrikesCount === 1
            ? 'STRIKE_2'
            : 'STRIKE_1';

    if (strikeLevel === 'STRIKE_3_SUSPENSION' || action === 'SUSPEND') {
      if (subjectType === 'ORGANIZER') {
        if (!hasAdminPermission(actor, ADMIN_PERMISSIONS.SUSPEND_ORGANIZER)) {
          return { status: 403, error: 'Suspending organizer requires SUSPEND_ORGANIZER permission.' };
        }
        await prisma.organizerProfile.updateMany({
          where: { userId: subjectId },
          data: { status: 'SUSPENDED', suspendedReason: `Trust & Safety: ${cleanReason}` },
        });
      } else {
        if (!hasAdminPermission(actor, ADMIN_PERMISSIONS.MANAGE_USERS)) {
          return { status: 403, error: 'Suspending user requires MANAGE_USERS permission.' };
        }
        await prisma.user.update({
          where: { id: subjectId },
          data: { status: 'SUSPENDED', suspensionReason: `Trust & Safety: ${cleanReason}` },
        });
      }
    }

    await prisma.moderationStrike.create({
      data: {
        subjectType,
        subjectId,
        subjectName,
        reportId: report.id,
        severity: strikeLevel,
        reason: cleanReason,
        issuedByAdminId: actor.id,
        issuedByName: actor.name,
      },
    });
  }

  const nextReportStatus =
    action === 'DISMISS' || action === 'APPROVE_CONTENT'
      ? 'DISMISSED'
      : action === 'ESCALATE'
        ? 'ESCALATED'
        : 'RESOLVED';

  await prisma.moderationReport.updateMany({
    where: {
      OR: [
        { id: report.id },
        { targetType: report.targetType, targetId: report.targetId, status: 'OPEN' },
      ],
    },
    data: {
      status: nextReportStatus,
      ...(action === 'ESCALATE' ? { severity: 'HIGH' } : {}),
      actionTaken: action,
      resolutionNote: cleanReason,
      resolvedByName: actor.name,
      resolvedAt: new Date(),
    },
  });

  await writeAuditLog({
    req,
    actor,
    action: `MODERATION_${action}`,
    targetType: 'MODERATION_REPORT',
    targetId: reportId,
    before: { status: report.status, actionTaken: report.actionTaken },
    after: {
      status: nextReportStatus,
      actionTaken: action,
      confirmedHoldersNotified,
    },
    reason: cleanReason,
  });

  if (subjectId && action !== 'DISMISS' && action !== 'APPROVE_CONTENT' && action !== 'ESCALATE') {
    await prisma.notification.create({
      data: {
        userPgId: subjectId,
        roleScope: subjectType,
        type: 'SYSTEM',
        title: `Moderation Notice: ${action.replace(/_/g, ' ')}`,
        message: `Action applied on "${report.targetTitle}": ${cleanReason}. You may submit an appeal if you believe this was in error.`,
        actionLabel: subjectType === 'ORGANIZER' ? 'View Studio' : 'My Profile',
        link: subjectType === 'ORGANIZER' ? '/organizer/dashboard' : '/profile',
      },
    });
  }

  const updated = await prisma.moderationReport.findUnique({ where: { id: reportId } });
  return { status: 200, report: updated ? withMongoId(updated) : null, confirmedHoldersNotified };
}

export async function decideModerationAppeal(params: {
  req: Request;
  actor: AuthUser;
  reportId: string;
  decision: 'APPROVE_RESTORE' | 'REJECT_APPEAL';
  reason: string;
}) {
  const { req, actor, reportId, decision } = params;
  const cleanReason = params.reason.trim();
  if (!cleanReason) {
    return { status: 400, error: 'A review reason is required when deciding an appeal.' };
  }

  const report = await prisma.moderationReport.findUnique({ where: { id: reportId } });
  if (!report) return { status: 404, error: 'Report not found' };

  let nextAppealStatus: string;
  let nextStatus: string;

  if (decision === 'APPROVE_RESTORE') {
    if (report.targetType === 'REVIEW') {
      await prisma.review
        .update({
          where: { id: report.targetId },
          data: {
            moderationStatus: 'PUBLISHED',
            organizerReplyHidden: false,
            moderatedBy: actor.name,
            moderatedAt: new Date(),
            moderationNote: `Appeal approved: ${cleanReason}`,
          },
        })
        .catch(() => {});
      const rev = await prisma.review.findUnique({
        where: { id: report.targetId },
        select: { eventId: true },
      });
      if (rev) await recalculateEventRating(rev.eventId);
    } else if (report.targetType === 'EVENT' || report.targetType === 'IMAGE') {
      await prisma.event
        .update({
          where: { id: report.targetId },
          data: { status: 'LIVE', imageModerationStatus: 'APPROVED' },
        })
        .catch(() => {});
    }

    await prisma.moderationStrike.updateMany({
      where: { reportId: report.id },
      data: {
        appealStatus: 'APPROVED_RESTORED',
        appealReviewedBy: actor.name,
        appealReviewedAt: new Date(),
        appealDecisionNote: cleanReason,
      },
    });

    nextAppealStatus = 'APPROVED';
    nextStatus = 'DISMISSED';
  } else {
    await prisma.moderationStrike.updateMany({
      where: { reportId: report.id },
      data: {
        appealStatus: 'REJECTED',
        appealReviewedBy: actor.name,
        appealReviewedAt: new Date(),
        appealDecisionNote: cleanReason,
      },
    });
    nextAppealStatus = 'REJECTED';
    nextStatus = 'RESOLVED';
  }

  const savedReport = await prisma.moderationReport.update({
    where: { id: report.id },
    data: {
      appealStatus: nextAppealStatus,
      status: nextStatus,
      appealResolutionNote: cleanReason,
    },
  });

  await writeAuditLog({
    req,
    actor,
    action: `MODERATION_APPEAL_${decision}`,
    targetType: 'MODERATION_REPORT',
    targetId: reportId,
    after: { appealStatus: savedReport.appealStatus, status: savedReport.status },
    reason: cleanReason,
  });

  if (report.targetOwnerId) {
    await prisma.notification.create({
      data: {
        userPgId: report.targetOwnerId,
        roleScope: report.targetType === 'USER' || report.targetType === 'REVIEW' ? 'USER' : 'ORGANIZER',
        type: 'SYSTEM',
        title:
          decision === 'APPROVE_RESTORE'
            ? `Appeal Approved & Content Restored`
            : `Appeal Declined`,
        message: `${report.targetTitle}: ${cleanReason}`,
        actionLabel: 'View Details',
        link: report.targetType === 'USER' || report.targetType === 'REVIEW' ? '/profile' : '/organizer/dashboard',
      },
    });
  }

  return { status: 200, report: withMongoId(savedReport) };
}
