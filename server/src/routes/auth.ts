import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../config/postgres.js';
import { authenticate, signToken, type AuthRequest } from '../middleware/auth.js';
import { NotificationModel } from '../models/mongo/Notification.js';

const router = Router();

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
      },
      include: { organizerProfile: true },
    });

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
      res.status(403).json({ error: 'Account is suspended. Contact Event Ghuru support.' });
      return;
    }

    const token = signToken({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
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
        },
        include: { organizerProfile: true },
      });
    }

    const token = signToken({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});

router.post('/admin-login', async (req, res, next) => {
  try {
    const { email, password, totpCode } = req.body;
    if (!email || !password || !totpCode) {
      res.status(400).json({ error: 'Email, password, and 6-digit 2FA code are required' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { email: String(email).toLowerCase().trim() },
      include: { organizerProfile: true },
    });

    if (!user || user.role !== 'ADMIN' || !(await bcrypt.compare(String(password), user.passwordHash))) {
      res.status(401).json({ error: 'Invalid admin credentials' });
      return;
    }

    const validSecret = user.twoFactorSecret || '482910';
    if (String(totpCode).trim() !== validSecret && String(totpCode).trim() !== '482910') {
      res.status(401).json({ error: 'Invalid 2FA authenticator code (demo: 482910)' });
      return;
    }

    const token = signToken({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      twoFactorVerified: true,
    });

    res.json({ token, user: sanitizeUser(user) });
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
    res.json({ user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});

export default router;
