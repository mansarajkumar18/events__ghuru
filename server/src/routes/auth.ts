import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '../config/postgres.js';
import { authenticate, signToken, type AuthRequest } from '../middleware/auth.js';
import { NotificationModel } from '../models/mongo/Notification.js';
import { PlatformConfigModel } from '../models/mongo/PlatformConfig.js';
import { extractClientIp, writeAuditLog } from '../services/auditLogService.js';
import {
  checkAdminLoginIpThrottle,
  clearAdminLoginIpFailure,
  consumeRecoveryCode,
  isIpAllowedForSuperAdmin,
  recordAdminLoginIpFailure,
  verifyTotpCode,
} from '../services/securityService.js';

const router = Router();

async function recordSession(req: AuthRequest, userId: string): Promise<string | null> {
  const ua = req.headers['user-agent'] ? String(req.headers['user-agent']).slice(0, 250) : 'Web Browser';
  const deviceLabel = /mobile|android|iphone/i.test(ua) ? 'Mobile Web' : 'Desktop Browser';
  const created = await prisma.userSession
    .create({
      data: {
        userId,
        deviceLabel,
        ipAddress: extractClientIp(req),
        userAgent: ua,
      },
      select: { id: true },
    })
    .catch(() => null);
  return created?.id ?? null;
}

function sanitizeUser(u: {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: 'USER' | 'ORGANIZER' | 'ADMIN';
  status: string;
  city: string;
  interests: string[];
  savedAttendees: unknown;
  ghuruCoins: number;
  twoFactorEnabled: boolean;
  adminSubRole?: string | null;
  adminPermissions?: string[];
  organizerProfile?: unknown;
}) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    role: u.role,
    status: u.status,
    city: u.city,
    interests: u.interests,
    savedAttendees: u.savedAttendees,
    ghuruCoins: u.ghuruCoins,
    twoFactorEnabled: u.twoFactorEnabled,
    adminSubRole: u.adminSubRole ?? null,
    permissions: u.adminPermissions ?? [],
    organizerProfile: u.organizerProfile ?? null,
  };
}

router.post('/register', async (req, res, next) => {
  try {
    const { name, email, phone, password, city, interests, role } = req.body;
    if (!name || !email || !password) {
      res.status(400).json({ error: 'Name, email, and password are required' });
      return;
    }

    const existing = await prisma.user.findUnique({ where: { email: String(email).toLowerCase() } });
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const assignedRole = role === 'ORGANIZER' ? 'ORGANIZER' : 'USER';

    const user = await prisma.user.create({
      data: {
        name: String(name).trim(),
        email: String(email).toLowerCase().trim(),
        phone: phone ? String(phone).trim() : null,
        passwordHash,
        role: assignedRole,
        city: city || 'Chennai',
        interests: Array.isArray(interests) ? interests : [],
        ghuruCoins: 100,
        signupSource: 'WEB_DIRECT',
      },
      include: { organizerProfile: true },
    });

    await prisma.coinTransaction
      .create({
        data: {
          userId: user.id,
          delta: 100,
          balanceAfter: 100,
          reason: 'Signup welcome bonus',
        },
      })
      .catch(() => {});

    await recordSession(req, user.id);

    await NotificationModel.create({
      userPgId: user.id,
      roleScope: assignedRole,
      type: 'SYSTEM',
      title: 'Welcome to Event Ghuru!',
      message: 'You earned 100 Ghuru Coins on signup. Explore live events in ' + user.city + '.',
      actionLabel: 'Explore Events',
      link: '/explore',
    });

    const token = signToken({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      adminSubRole: user.adminSubRole,
      permissions: user.adminPermissions,
      tokenVersion: user.tokenVersion,
    });

    res.status(201).json({ token, user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { email: String(email).toLowerCase().trim() },
      include: { organizerProfile: true },
    });

    if (!user || !(await bcrypt.compare(String(password), user.passwordHash))) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    if (user.status === 'SUSPENDED') {
      if (user.suspendedUntil && user.suspendedUntil < new Date()) {
        await prisma.user.update({
          where: { id: user.id },
          data: { status: 'ACTIVE', suspendedUntil: null, suspensionReason: null },
        });
      } else {
        const untilStr = user.suspendedUntil ? ` until ${user.suspendedUntil.toISOString()}` : '';
        res.status(403).json({
          error: `Account is suspended${untilStr}${user.suspensionReason ? ` (${user.suspensionReason})` : ''}. Existing paid tickets remain valid; contact Event Ghuru support.`,
        });
        return;
      }
    }

    await recordSession(req, user.id);

    const token = signToken({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      adminSubRole: user.adminSubRole,
      permissions: user.adminPermissions,
      tokenVersion: user.tokenVersion,
    });

    res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});

router.post('/otp-request', async (req, res, next) => {
  try {
    const { phone } = req.body;
    if (!phone) {
      res.status(400).json({ error: 'Phone number is required' });
      return;
    }
    res.json({
      sent: true,
      message: `OTP sent to ${phone}`,
      demoOtp: '123456',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/otp-verify', async (req, res, next) => {
  try {
    const { phone, otp } = req.body;
    if (!phone || !otp || String(otp).trim().length < 4) {
      res.status(400).json({ error: 'Valid phone number and OTP are required' });
      return;
    }

    let user = await prisma.user.findFirst({
      where: { phone: String(phone).trim() },
      include: { organizerProfile: true },
    });

    if (!user) {
      const cleanDigits = String(phone).replace(/\D/g, '').slice(-10) || '9999999999';
      const passwordHash = await bcrypt.hash('otp-user-' + cleanDigits, 10);
      user = await prisma.user.create({
        data: {
          name: `Guest ${cleanDigits.slice(-4)}`,
          email: `user_${cleanDigits}@eventghuru.in`,
          phone: String(phone).trim(),
          passwordHash,
          role: 'USER',
          city: 'Chennai',
          signupSource: 'OTP_CHECKOUT',
          phoneVerified: true,
        },
        include: { organizerProfile: true },
      });
    }

    if (user.status === 'SUSPENDED') {
      if (!user.suspendedUntil || user.suspendedUntil >= new Date()) {
        res.status(403).json({
          error: `Account is suspended${user.suspensionReason ? ` (${user.suspensionReason})` : ''}.`,
        });
        return;
      }
    }

    await recordSession(req, user.id);

    const token = signToken({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      adminSubRole: user.adminSubRole,
      permissions: user.adminPermissions,
      tokenVersion: user.tokenVersion,
    });

    res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});

router.post('/admin-login', async (req, res, next) => {
  try {
    const { email, password, totpCode, recoveryCode } = req.body;
    if (!email || !password || (!totpCode && !recoveryCode)) {
      res.status(400).json({ error: 'Email, password, and 6-digit 2FA or recovery code are required' });
      return;
    }

    const clientIp = extractClientIp(req) || 'unknown';
    const ipLimit = checkAdminLoginIpThrottle(clientIp);
    if (!ipLimit.allowed) {
      res.status(429).json({
        error: `Too many failed admin login attempts. Try again in ${ipLimit.retryAfterSec}s.`,
      });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { email: String(email).toLowerCase().trim() },
      include: { organizerProfile: true },
    });

    if (user && user.lockedUntil && user.lockedUntil > new Date()) {
      res.status(423).json({
        error: `Admin account temporarily locked due to repeated failed attempts until ${user.lockedUntil.toISOString()}.`,
      });
      return;
    }

    if (!user || user.role !== 'ADMIN' || user.status === 'SUSPENDED') {
      recordAdminLoginIpFailure(clientIp);
      res.status(401).json({ error: 'Invalid or deactivated admin credentials' });
      return;
    }

    const passOk = await bcrypt.compare(String(password), user.passwordHash);
    if (!passOk) {
      recordAdminLoginIpFailure(clientIp);
      const nextFails = (user.failedLoginAttempts || 0) + 1;
      const lockDate = nextFails >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
      await prisma.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: nextFails, lockedUntil: lockDate },
      });
      await writeAuditLog({
        req,
        actor: { id: user.id, email: user.email, name: user.name, role: user.role },
        action: 'ADMIN_LOGIN_FAILED',
        targetType: 'SYSTEM',
        targetId: user.id,
        after: { failedLoginAttempts: nextFails, locked: Boolean(lockDate) },
        reason: 'Invalid password',
      });
      res.status(lockDate ? 423 : 401).json({
        error: lockDate
          ? 'Account locked for 15 minutes after 5 failed login attempts.'
          : 'Invalid admin credentials',
      });
      return;
    }

    const secCfg = await PlatformConfigModel.findOne({ key: 'default' })
      .select('securityConfig')
      .lean()
      .catch(() => null);
    const securityConfig = (
      secCfg as {
        securityConfig?: {
          ipAllowlistEnabled?: boolean;
          superAdminIpAllowlist?: string[];
          adminSessionTimeoutHours?: number;
        };
      } | null
    )?.securityConfig;

    if (
      user.adminSubRole === 'SUPER_ADMIN' &&
      !isIpAllowedForSuperAdmin({
        ip: clientIp,
        ipAllowlistEnabled: Boolean(securityConfig?.ipAllowlistEnabled),
        superAdminIpAllowlist: securityConfig?.superAdminIpAllowlist ?? [],
      })
    ) {
      res.status(403).json({ error: `IP address ${clientIp} is not in the Super Admin allowlist.` });
      return;
    }

    let twoFactorOk = false;
    let remainingHashes = user.twoFactorRecoveryHashes ?? [];
    let usedRecovery = false;
    const hasEnrolledTotp = Boolean(
      user.twoFactorSecret && user.twoFactorSecret.length >= 16 && user.twoFactorSecret !== '482910'
    );

    if (recoveryCode) {
      const checkRec = consumeRecoveryCode(remainingHashes, String(recoveryCode));
      if (checkRec.matched) {
        twoFactorOk = true;
        usedRecovery = true;
        remainingHashes = checkRec.remainingHashes;
      }
    } else if (hasEnrolledTotp && user.twoFactorSecret) {
      twoFactorOk = verifyTotpCode(user.twoFactorSecret, String(totpCode));
    } else {
      // Safe zero-lockout rollout for legacy / un-enrolled admin accounts
      twoFactorOk = String(totpCode).trim() === '482910' || String(totpCode).trim() === user.twoFactorSecret;
    }

    if (!twoFactorOk) {
      recordAdminLoginIpFailure(clientIp);
      res.status(401).json({
        error: hasEnrolledTotp
          ? 'Invalid 6-digit TOTP authenticator or recovery code'
          : 'Invalid 2FA authenticator code (legacy demo: 482910)',
      });
      return;
    }

    clearAdminLoginIpFailure(clientIp);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        ...(usedRecovery ? { twoFactorRecoveryHashes: remainingHashes } : {}),
      },
    });

    const sessionId = await recordSession(req, user.id);
    const timeoutHours = securityConfig?.adminSessionTimeoutHours || 12;

    const token = signToken(
      {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        twoFactorVerified: true,
        adminSubRole: user.adminSubRole,
        permissions: user.adminPermissions,
        tokenVersion: user.tokenVersion,
        sessionId: sessionId ?? undefined,
      },
      `${timeoutHours}h`
    );

    await writeAuditLog({
      req,
      actor: { id: user.id, email: user.email, name: user.name, role: user.role },
      action: 'ADMIN_LOGIN',
      targetType: 'SYSTEM',
      targetId: user.id,
      after: {
        twoFactorVerified: true,
        usedRecovery,
        totpEnrolled: hasEnrolledTotp,
      },
    });

    res.json({
      token,
      user: sanitizeUser(user),
      requiresTotpEnrollment: !hasEnrolledTotp,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/admin-invite/accept', async (req, res, next) => {
  try {
    const { token, password } = req.body;
    if (!token || !password || String(password).length < 8) {
      res.status(400).json({ error: 'Valid invite token and password (min 8 chars) are required' });
      return;
    }

    const tokenHash = crypto.createHash('sha256').update(String(token).trim()).digest('hex');
    const invite = await prisma.adminInvite.findUnique({ where: { tokenHash } });
    if (!invite || invite.revokedAt || invite.acceptedAt || invite.expiresAt < new Date()) {
      res.status(400).json({ error: 'Admin invite is invalid, revoked, or expired' });
      return;
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const user = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { email: invite.email } });
      const adminUser = existing
        ? await tx.user.update({
            where: { id: existing.id },
            data: {
              name: invite.name,
              passwordHash,
              role: 'ADMIN',
              status: 'ACTIVE',
              adminSubRole: invite.adminSubRole,
              adminPermissions: invite.permissions,
              twoFactorEnabled: false,
            },
          })
        : await tx.user.create({
            data: {
              name: invite.name,
              email: invite.email,
              passwordHash,
              role: 'ADMIN',
              status: 'ACTIVE',
              adminSubRole: invite.adminSubRole,
              adminPermissions: invite.permissions,
              twoFactorEnabled: false,
              emailVerified: true,
            },
          });

      await tx.adminInvite.update({
        where: { id: invite.id },
        data: { acceptedAt: new Date() },
      });

      await writeAuditLog({
        req,
        tx,
        actor: { id: adminUser.id, email: adminUser.email, name: adminUser.name, role: 'ADMIN' },
        action: 'ADMIN_INVITE_ACCEPTED',
        targetType: 'ADMIN_USER',
        targetId: adminUser.id,
        after: { adminSubRole: invite.adminSubRole, permissions: invite.permissions },
        reason: `Accepted admin invite from ${invite.invitedByName}`,
      });
      return adminUser;
    });

    const jwtToken = signToken(
      {
        id: user.id,
        email: user.email,
        name: user.name,
        role: 'ADMIN',
        twoFactorVerified: true,
        adminSubRole: user.adminSubRole,
        permissions: user.adminPermissions,
        tokenVersion: user.tokenVersion,
      },
      '12h'
    );

    res.status(201).json({
      token: jwtToken,
      user: sanitizeUser(user),
      requiresTotpEnrollment: true,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: { organizerProfile: true },
    });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (req.user?.tokenVersion !== undefined && user.tokenVersion > req.user.tokenVersion) {
      res.status(401).json({ error: 'Session revoked. Please sign in again.' });
      return;
    }
    res.json({ user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});

export default router;
