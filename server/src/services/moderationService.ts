import type { Request } from 'express';
import mongoose from 'mongoose';
import { prisma } from '../config/postgres.js';
import { EventModel } from '../models/mongo/Event.js';
import { ModerationReportModel } from '../models/mongo/ModerationReport.js';
import { ModerationStrikeModel } from '../models/mongo/ModerationStrike.js';
import { NotificationModel } from '../models/mongo/Notification.js';
import { ReviewModel } from '../models/mongo/Review.js';
import { ADMIN_PERMISSIONS } from '../constants/permissions.js';
import { hasAdminPermission, type AuthUser } from '../middleware/auth.js';
import { maskEmail, maskName } from '../utils/privacy.js';
import { writeAuditLog } from './auditLogService.js';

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

export async function recalculateEventRating(eventId: string | mongoose.Types.ObjectId) {
  const published = await ReviewModel.find({
    eventId,
    moderationStatus: 'PUBLISHED',
  })
    .select('rating')
    .lean();

  const count = published.length;
  const avg =
    count > 0
      ? Number((published.reduce((s, r) => s + Number(r.rating || 0), 0) / count).toFixed(1))
      : 0;

  await EventModel.updateOne(
    { _id: eventId },
    { $set: { ratingCount: count, ratingAvg: avg } }
  );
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
      ModerationReportModel.find({})
        .select('targetType targetId status reporterPgId reporterName')
        .lean(),
      ModerationReportModel.find(query).lean(),
      ReviewModel.find({
        moderationStatus: { $in: ['FLAGGED', 'PUBLISHED', 'REMOVED'] },
      })
        .sort({ createdAt: -1 })
        .limit(40)
        .lean(),
      ModerationReportModel.countDocuments({ status: 'OPEN' }),
      ModerationReportModel.countDocuments({ status: 'ESCALATED' }),
      ModerationReportModel.countDocuments({ status: 'APPEALED' }),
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
  const report = await ModerationReportModel.findById(reportId).lean();
  if (!report) return null;

  const [groupedReports, allReporterReports] = await Promise.all([
    ModerationReportModel.find({
      targetType: report.targetType,
      targetId: report.targetId,
    })
      .sort({ createdAt: -1 })
      .lean(),
    ModerationReportModel.find({
      $or: [
        ...(report.reporterPgId ? [{ reporterPgId: report.reporterPgId }] : []),
        { reporterName: report.reporterName },
      ],
    })
      .select('reporterPgId reporterName status')
      .lean(),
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
    const isObj = /^[0-9a-fA-F]{24}$/.test(report.targetId);
    const ev = isObj ? await EventModel.findById(report.targetId).lean() : null;
    if (ev) {
      targetContent = {
        kind: report.targetType,
        id: String(ev._id),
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
        prisma.booking.count({ where: { eventMongoId: String(ev._id), status: 'CONFIRMED' } }),
        ev.organizerPgId
          ? prisma.organizerProfile.findUnique({
              where: { userId: ev.organizerPgId },
              select: { id: true, brandName: true, kycStatus: true, status: true },
            })
          : Promise.resolve(null),
        ModerationStrikeModel.find({
          subjectType: 'ORGANIZER',
          subjectId: ev.organizerPgId || report.organizerName,
        })
          .sort({ createdAt: -1 })
          .lean(),
      ]);
      priorStrikes = orgStrikes;
      context = {
        confirmedBookingsCount: bookingsCount,
        organizerProfile: orgProfile,
      };
    }
  } else if (report.targetType === 'REVIEW') {
    const isObj = /^[0-9a-fA-F]{24}$/.test(report.targetId);
    const rev = isObj ? await ReviewModel.findById(report.targetId).lean() : null;
    if (rev) {
      targetContent = {
        kind: 'REVIEW',
        id: String(rev._id),
        eventId: String(rev.eventId),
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
      priorStrikes = await ModerationStrikeModel.find({
        subjectType: 'USER',
        subjectId: rev.userPgId,
      })
        .sort({ createdAt: -1 })
        .lean();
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
      priorStrikes = await ModerationStrikeModel.find({
        subjectType: 'ORGANIZER',
        subjectId: org.userId,
      })
        .sort({ createdAt: -1 })
        .lean();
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
      priorStrikes = await ModerationStrikeModel.find({
        subjectType: 'USER',
        subjectId: u.id,
      })
        .sort({ createdAt: -1 })
        .lean();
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

  const report = await ModerationReportModel.findById(reportId);
  if (!report) {
    return { status: 404, error: 'Moderation report not found' };
  }

  let subjectType: 'ORGANIZER' | 'USER' = 'ORGANIZER';
  let subjectId: string | null = report.targetOwnerId || null;
  let subjectName = report.organizerName || report.targetTitle;
  let confirmedHoldersNotified = 0;

  if (action === 'HIDE_REVIEW' || action === 'RESTORE_REVIEW') {
    const rev = /^[0-9a-fA-F]{24}$/.test(report.targetId)
      ? await ReviewModel.findById(report.targetId)
      : null;
    if (!rev) return { status: 404, error: 'Target review not found' };

    subjectType = 'USER';
    subjectId = rev.userPgId;
    subjectName = rev.userName;
    rev.moderationStatus = action === 'HIDE_REVIEW' ? 'REMOVED' : 'PUBLISHED';
    if (typeof params.hideOrganizerReply === 'boolean') {
      rev.organizerReplyHidden = params.hideOrganizerReply;
    } else if (action === 'RESTORE_REVIEW') {
      rev.organizerReplyHidden = false;
    }
    rev.moderatedBy = actor.name;
    rev.moderatedAt = new Date();
    rev.moderationNote = cleanReason;
    await rev.save();
    await recalculateEventRating(rev.eventId);
  } else if (action === 'UNPUBLISH_EVENT' || action === 'RESTORE_EVENT') {
    const ev = /^[0-9a-fA-F]{24}$/.test(report.targetId)
      ? await EventModel.findById(report.targetId)
      : null;
    if (!ev) return { status: 404, error: 'Target event not found' };

    subjectType = 'ORGANIZER';
    subjectId = ev.organizerPgId;
    subjectName = ev.organizerName;

    if (action === 'UNPUBLISH_EVENT') {
      ev.status = 'FLAGGED';
      ev.approvalNotes = `Hidden by Trust & Safety: ${cleanReason}`;
      await ev.save();

      // Paid customer safety: NEVER silently cancel valid paid tickets; notify all confirmed holders with refund/support path
      const confirmedBookings = await prisma.booking.findMany({
        where: { eventMongoId: String(ev._id), status: 'CONFIRMED', userId: { not: null } },
        select: { userId: true, bookingCode: true },
      });
      const notifiedUsers = new Set<string>();
      for (const b of confirmedBookings) {
        if (b.userId && !notifiedUsers.has(b.userId)) {
          notifiedUsers.add(b.userId);
          await NotificationModel.create({
            userPgId: b.userId,
            roleScope: 'USER',
            type: 'SYSTEM',
            title: `Important Update on ${ev.title}`,
            message: `Ticket sales for ${ev.title} are paused under review (${cleanReason}). Your existing paid booking (${b.bookingCode}) remains valid, or you may request a full policy refund in My Bookings.`,
            actionLabel: 'My Bookings',
            link: '/my-bookings',
          });
        }
      }
      confirmedHoldersNotified = notifiedUsers.size;
    } else {
      ev.status = 'LIVE';
      await ev.save();
    }
  } else if (action === 'REMOVE_IMAGE') {
    const ev = /^[0-9a-fA-F]{24}$/.test(report.targetId)
      ? await EventModel.findById(report.targetId)
      : null;
    if (!ev) return { status: 404, error: 'Target event for image moderation not found' };
    subjectType = 'ORGANIZER';
    subjectId = ev.organizerPgId;
    subjectName = ev.organizerName;
    ev.imageModerationStatus = 'FLAGGED';
    ev.galleryImages = [];
    await ev.save();
  } else if (action === 'WARN' || action === 'ISSUE_STRIKE' || action === 'SUSPEND') {
    if (report.targetType === 'REVIEW' || report.targetType === 'USER') {
      subjectType = 'USER';
      if (!subjectId) {
        if (report.targetType === 'USER') subjectId = report.targetId;
        else if (/^[0-9a-fA-F]{24}$/.test(report.targetId)) {
          const rev = await ReviewModel.findById(report.targetId).select('userPgId userName').lean();
          if (rev) {
            subjectId = rev.userPgId;
            subjectName = rev.userName;
          }
        }
      }
    } else {
      subjectType = 'ORGANIZER';
      if (!subjectId && /^[0-9a-fA-F]{24}$/.test(report.targetId)) {
        const ev = await EventModel.findById(report.targetId).select('organizerPgId organizerName').lean();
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

    const existingStrikesCount = await ModerationStrikeModel.countDocuments({
      subjectType,
      subjectId,
      appealStatus: { $ne: 'APPROVED_RESTORED' },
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

    await ModerationStrikeModel.create({
      subjectType,
      subjectId,
      subjectName,
      reportId: String(report._id),
      severity: strikeLevel,
      reason: cleanReason,
      issuedByAdminId: actor.id,
      issuedByName: actor.name,
    });
  }

  const nextReportStatus =
    action === 'DISMISS' || action === 'APPROVE_CONTENT'
      ? 'DISMISSED'
      : action === 'ESCALATE'
        ? 'ESCALATED'
        : 'RESOLVED';

  // Resolve grouped duplicate open reports on same target cleanly
  await ModerationReportModel.updateMany(
    {
      $or: [
        { _id: report._id },
        { targetType: report.targetType, targetId: report.targetId, status: 'OPEN' },
      ],
    },
    {
      $set: {
        status: nextReportStatus,
        ...(action === 'ESCALATE' ? { severity: 'HIGH' } : {}),
        actionTaken: action,
        resolutionNote: cleanReason,
        resolvedByName: actor.name,
        resolvedAt: new Date(),
      },
    }
  );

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
    await NotificationModel.create({
      userPgId: subjectId,
      roleScope: subjectType,
      type: 'SYSTEM',
      title: `Moderation Notice: ${action.replace(/_/g, ' ')}`,
      message: `Action applied on "${report.targetTitle}": ${cleanReason}. You may submit an appeal if you believe this was in error.`,
      actionLabel: subjectType === 'ORGANIZER' ? 'View Studio' : 'My Profile',
      link: subjectType === 'ORGANIZER' ? '/organizer/dashboard' : '/profile',
    });
  }

  const updated = await ModerationReportModel.findById(reportId).lean();
  return { status: 200, report: updated, confirmedHoldersNotified };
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

  const report = await ModerationReportModel.findById(reportId);
  if (!report) return { status: 404, error: 'Report not found' };

  if (decision === 'APPROVE_RESTORE') {
    if (report.targetType === 'REVIEW' && /^[0-9a-fA-F]{24}$/.test(report.targetId)) {
      await ReviewModel.updateOne(
        { _id: report.targetId },
        {
          $set: {
            moderationStatus: 'PUBLISHED',
            organizerReplyHidden: false,
            moderatedBy: actor.name,
            moderatedAt: new Date(),
            moderationNote: `Appeal approved: ${cleanReason}`,
          },
        }
      );
      const rev = await ReviewModel.findById(report.targetId).select('eventId').lean();
      if (rev) await recalculateEventRating(rev.eventId);
    } else if (
      (report.targetType === 'EVENT' || report.targetType === 'IMAGE') &&
      /^[0-9a-fA-F]{24}$/.test(report.targetId)
    ) {
      await EventModel.updateOne(
        { _id: report.targetId },
        { $set: { status: 'LIVE', imageModerationStatus: 'APPROVED' } }
      );
    }

    await ModerationStrikeModel.updateMany(
      { reportId: String(report._id) },
      {
        $set: {
          appealStatus: 'APPROVED_RESTORED',
          appealReviewedBy: actor.name,
          appealReviewedAt: new Date(),
          appealDecisionNote: cleanReason,
        },
      }
    );

    report.appealStatus = 'APPROVED';
    report.status = 'DISMISSED';
  } else {
    await ModerationStrikeModel.updateMany(
      { reportId: String(report._id) },
      {
        $set: {
          appealStatus: 'REJECTED',
          appealReviewedBy: actor.name,
          appealReviewedAt: new Date(),
          appealDecisionNote: cleanReason,
        },
      }
    );
    report.appealStatus = 'REJECTED';
    report.status = 'RESOLVED';
  }

  report.appealResolutionNote = cleanReason;
  await report.save();

  await writeAuditLog({
    req,
    actor,
    action: `MODERATION_APPEAL_${decision}`,
    targetType: 'MODERATION_REPORT',
    targetId: reportId,
    after: { appealStatus: report.appealStatus, status: report.status },
    reason: cleanReason,
  });

  if (report.targetOwnerId) {
    await NotificationModel.create({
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
    });
  }

  return { status: 200, report };
}
