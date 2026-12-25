import { Router } from 'express';
import crypto from 'node:crypto';
import { prisma } from '../config/postgres.js';
import { authenticate, optionalAuth, type AuthRequest } from '../middleware/auth.js';
import { asJsonArray, withMongoId } from '../utils/prismaCompat.js';
import { computeOrderFeeSnapshot } from '../services/settingsService.js';

const router = Router();

function makeInviteCode(): string {
  return `GRP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

async function computeUnitAllIn(event: { minPriceInr: number; ticketTiers: unknown }, selectedOption?: string | null): Promise<number> {
  const cfg = await prisma.platformConfig.findUnique({
    where: { key: 'default' },
    select: { commissionPercent: true, convenienceFeePercent: true, gstPercent: true },
  });
  const tiers = asJsonArray<{ name?: string; priceInr?: number }>(event.ticketTiers);
  const matchedTier = selectedOption
    ? tiers.find((t) => t.name && selectedOption.toLowerCase().includes(t.name.toLowerCase()))
    : tiers[0];
  const base = Number(matchedTier?.priceInr ?? event.minPriceInr) || 0;
  if (base <= 0) return 0;
  return computeOrderFeeSnapshot({
    subtotalInr: base,
    commissionPercent: cfg?.commissionPercent ?? 8.0,
    convenienceFeePercent: cfg?.convenienceFeePercent ?? 6.5,
    gstPercent: cfg?.gstPercent ?? 18.0,
  }).totalBeforeDiscountInr;
}

function buildVoteOptions(event: { sessions: unknown; ticketTiers: unknown }): string[] {
  const tiers = asJsonArray<{ name?: string }>(event.ticketTiers)
    .map((t) => t.name)
    .filter((n): n is string => Boolean(n))
    .slice(0, 4);
  if (tiers.length > 0) return tiers;
  const sessions = asJsonArray<{ label?: string }>(event.sessions)
    .map((s) => s.label)
    .filter((n): n is string => Boolean(n))
    .slice(0, 3);
  return sessions.length > 0 ? sessions : ['Standard Entry'];
}

router.get('/my', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const email = req.user!.email.toLowerCase();
    const groups = await prisma.groupOuting.findMany({
      where: {
        OR: [
          { hostUserId: req.user!.id },
          { members: { some: { OR: [{ userId: req.user!.id }, { email }] } } },
        ],
      },
      include: { members: true },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    const eventIds = Array.from(new Set(groups.map((g) => g.eventId)));
    const events =
      eventIds.length > 0
        ? await prisma.event.findMany({
            where: { id: { in: eventIds } },
            select: { id: true, slug: true, title: true, city: true, dateDisplay: true, coverImage: true },
          })
        : [];
    const evMap = new Map(events.map((e) => [e.id, e]));

    res.json({
      groups: groups.map((g) => ({
        ...g,
        event: evMap.get(g.eventId) || null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const eventId = String(req.body?.eventId || '').trim();
    const name = String(req.body?.name || '').trim().slice(0, 80);
    const payMode = req.body?.payMode === 'HOST_PAYS_ALL' ? 'HOST_PAYS_ALL' : 'SPLIT';
    const maxMembers = Math.min(20, Math.max(2, Number(req.body?.maxMembers) || 6));
    const deadlineHours = Math.min(168, Math.max(1, Number(req.body?.deadlineHours) || 24));

    if (!eventId || !name) {
      res.status(400).json({ error: 'Event and group name are required' });
      return;
    }

    const event = await prisma.event.findFirst({
      where: { OR: [{ id: eventId }, { slug: eventId }] },
    });
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }

    const unitPrice = await computeUnitAllIn(event);
    const paymentDeadlineAt = new Date(Date.now() + deadlineHours * 3600 * 1000);
    const code = makeInviteCode();

    const group = await prisma.groupOuting.create({
      data: {
        code,
        eventId: event.id,
        hostUserId: req.user!.id,
        name,
        payMode,
        status: 'VOTING',
        maxMembers,
        paymentDeadlineAt,
        members: {
          create: {
            userId: req.user!.id,
            name: req.user!.name,
            email: req.user!.email.toLowerCase(),
            isHost: true,
            shareAmountInr: unitPrice,
            paymentStatus: 'PENDING',
          },
        },
      },
      include: { members: true },
    });

    res.status(201).json({ group });
  } catch (err) {
    next(err);
  }
});

router.get('/:code', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const code = String(req.params.code).toUpperCase();
    const group = await prisma.groupOuting.findUnique({
      where: { code },
      include: { members: { orderBy: { joinedAt: 'asc' } } },
    });
    if (!group) {
      res.status(404).json({ error: 'Group invite not found' });
      return;
    }
    const event = await prisma.event.findUnique({ where: { id: group.eventId } });
    const voteOptions = event ? buildVoteOptions(event) : ['Standard Entry'];
    const activeMembers = group.members.filter((m) => m.paymentStatus !== 'DROPPED');
    const votes = voteOptions.map((opt) => ({
      option: opt,
      count: activeMembers.filter((m) => m.votedOption === opt).length,
    }));

    const isExpired = new Date(group.paymentDeadlineAt) <= new Date() && group.status !== 'CONFIRMED';
    const effectiveStatus = isExpired ? 'EXPIRED' : group.status;

    res.json({
      group: {
        ...group,
        status: effectiveStatus,
      },
      event: event ? withMongoId(event) : null,
      voteOptions,
      votes,
      isHost: Boolean(req.user?.id && req.user.id === group.hostUserId),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:code/join', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const code = String(req.params.code).toUpperCase();
    const name = String(req.body?.name || req.user?.name || '').trim();
    const email = String(req.body?.email || req.user?.email || '')
      .trim()
      .toLowerCase();

    if (!name || name.length < 2 || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Valid name and email are required to join' });
      return;
    }

    const group = await prisma.groupOuting.findUnique({
      where: { code },
      include: { members: true },
    });
    if (!group) {
      res.status(404).json({ error: 'Group invite not found' });
      return;
    }
    if (group.inviteRevoked) {
      res.status(403).json({ error: 'This invite link has been revoked by the host' });
      return;
    }
    if (new Date(group.paymentDeadlineAt) <= new Date() && group.status !== 'CONFIRMED') {
      res.status(400).json({ error: 'This group outing deadline has expired' });
      return;
    }
    const existing = group.members.find((m) => m.email === email);
    if (existing) {
      res.json({ joined: true, member: existing, alreadyMember: true });
      return;
    }
    const activeCount = group.members.filter((m) => m.paymentStatus !== 'DROPPED').length;
    if (activeCount >= group.maxMembers) {
      res.status(400).json({ error: 'Group has reached maximum member capacity' });
      return;
    }

    const event = await prisma.event.findUnique({ where: { id: group.eventId } });
    const unitPrice = event ? await computeUnitAllIn(event, group.lockedOption) : 0;

    const member = await prisma.groupMember.create({
      data: {
        groupId: group.id,
        userId: req.user?.id ?? null,
        name,
        email,
        shareAmountInr: unitPrice,
        paymentStatus: 'PENDING',
      },
    });

    res.status(201).json({ joined: true, member });
  } catch (err) {
    next(err);
  }
});

router.post('/:code/vote', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const code = String(req.params.code).toUpperCase();
    const email = String(req.body?.email || req.user?.email || '')
      .trim()
      .toLowerCase();
    const option = String(req.body?.option || '').trim();

    if (!email || !option) {
      res.status(400).json({ error: 'Member email and option are required' });
      return;
    }

    const group = await prisma.groupOuting.findUnique({
      where: { code },
      include: { members: true },
    });
    if (!group) {
      res.status(404).json({ error: 'Group not found' });
      return;
    }
    if (group.lockedOption) {
      res.status(400).json({ error: 'Voting is already locked by the host' });
      return;
    }
    const member = group.members.find((m) => m.email === email);
    if (!member) {
      res.status(404).json({ error: 'Join the group first before voting' });
      return;
    }

    const updated = await prisma.groupMember.update({
      where: { id: member.id },
      data: { votedOption: option },
    });
    res.json({ voted: true, member: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/:code/lock', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const code = String(req.params.code).toUpperCase();
    const option = String(req.body?.option || '').trim();
    const group = await prisma.groupOuting.findUnique({
      where: { code },
      include: { members: true },
    });
    if (!group) {
      res.status(404).json({ error: 'Group not found' });
      return;
    }
    if (group.hostUserId !== req.user!.id && req.user!.role !== 'ADMIN') {
      res.status(403).json({ error: 'Only the group host can lock the choice' });
      return;
    }
    if (!option) {
      res.status(400).json({ error: 'Choose an option to lock' });
      return;
    }

    const event = await prisma.event.findUnique({ where: { id: group.eventId } });
    const unitPrice = event ? await computeUnitAllIn(event, option) : 0;

    await prisma.groupMember.updateMany({
      where: { groupId: group.id, paymentStatus: 'PENDING' },
      data: { shareAmountInr: unitPrice },
    });

    const updated = await prisma.groupOuting.update({
      where: { id: group.id },
      data: { lockedOption: option, status: 'PAYING' },
      include: { members: true },
    });

    res.json({ locked: true, group: updated, unitPrice });
  } catch (err) {
    next(err);
  }
});

router.post('/:code/members/:memberId/pay', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const code = String(req.params.code).toUpperCase();
    const memberId = String(req.params.memberId);
    const coverByHost = Boolean(req.body?.coverByHost);

    const group = await prisma.groupOuting.findUnique({
      where: { code },
      include: { members: true },
    });
    if (!group) {
      res.status(404).json({ error: 'Group not found' });
      return;
    }
    if (coverByHost && group.hostUserId !== req.user?.id) {
      res.status(403).json({ error: 'Only the group host can cover another member share' });
      return;
    }

    const member = group.members.find((m) => m.id === memberId);
    if (!member) {
      res.status(404).json({ error: 'Member not found' });
      return;
    }

    await prisma.groupMember.update({
      where: { id: member.id },
      data: {
        paymentStatus: coverByHost ? 'COVERED_BY_HOST' : 'PAID',
        paidAt: new Date(),
      },
    });

    const refreshed = await prisma.groupOuting.findUnique({
      where: { id: group.id },
      include: { members: true },
    });
    const active = (refreshed?.members || []).filter((m) => m.paymentStatus !== 'DROPPED');
    const allPaid =
      active.length > 0 &&
      active.every((m) => m.paymentStatus === 'PAID' || m.paymentStatus === 'COVERED_BY_HOST');

    if (allPaid && refreshed?.status !== 'CONFIRMED') {
      await prisma.groupOuting.update({
        where: { id: group.id },
        data: { status: 'CONFIRMED' },
      });
    }

    res.json({ paid: true, status: allPaid ? 'CONFIRMED' : refreshed?.status });
  } catch (err) {
    next(err);
  }
});

router.delete('/:code/members/:memberId', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const code = String(req.params.code).toUpperCase();
    const memberId = String(req.params.memberId);
    const group = await prisma.groupOuting.findUnique({
      where: { code },
      include: { members: true },
    });
    if (!group) {
      res.status(404).json({ error: 'Group not found' });
      return;
    }
    if (group.hostUserId !== req.user!.id && req.user!.role !== 'ADMIN') {
      res.status(403).json({ error: 'Only the host can remove members' });
      return;
    }
    const member = group.members.find((m) => m.id === memberId);
    if (!member || member.isHost) {
      res.status(400).json({ error: 'Cannot remove host or missing member' });
      return;
    }
    if (member.paymentStatus === 'PAID' || member.paymentStatus === 'COVERED_BY_HOST') {
      res.status(400).json({ error: 'Cannot remove a member whose share is already paid' });
      return;
    }
    await prisma.groupMember.update({
      where: { id: member.id },
      data: { paymentStatus: 'DROPPED' },
    });
    res.json({ removed: true, memberId });
  } catch (err) {
    next(err);
  }
});

router.post('/:code/revoke', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const code = String(req.params.code).toUpperCase();
    const group = await prisma.groupOuting.findUnique({ where: { code } });
    if (!group) {
      res.status(404).json({ error: 'Group not found' });
      return;
    }
    if (group.hostUserId !== req.user!.id && req.user!.role !== 'ADMIN') {
      res.status(403).json({ error: 'Only the host can revoke the invite link' });
      return;
    }
    await prisma.groupOuting.update({
      where: { id: group.id },
      data: { inviteRevoked: !group.inviteRevoked },
    });
    res.json({ inviteRevoked: !group.inviteRevoked });
  } catch (err) {
    next(err);
  }
});

export default router;
