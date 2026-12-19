import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/postgres.js';

const IMG_CONCERT =
  'https://lh3.googleusercontent.com/aida/ALJJyrDAQJr3o7NnYFjXUUQ4p7bD-3WeX80Z5_9Ili1PXwK4zwwbTDC8CQeGBBVnSqVkvm0XTC_LDUpGrDzl8wrDi56uvlIGE7a3KmyIoSkRInnCc6ESyPunj0ULEU1WiyNPwWtVMMJU7DeDFHFQYF7wO85C6dFKK36fhPnyNAkLmIrVzY8x7k7gnavKhTAbwoi7bVFA2esHjFbWqNs3-YHxT_9LKkl5TH3KA8-ecXgOMCjvgnBvxqdRAnAC';
const IMG_COMEDY =
  'https://lh3.googleusercontent.com/aida/ALJJyrDNp1NITsmgVCVr9u2ejoN3tX2QptK1EgeMONGaivzgHPBcsoRVCSHgTTSHY_uLoB4EP0Z0bc-ZPwa5rdhitkgNCZfXLhVRbLONgFGTKyzKEAlIm5H7nVM0qSeuIY9G692PfXXkeQBAGN6yly9ZIbRkMXqCEAAgpWg22oFDT4AFkf44ocdIHe2Fe2qx0fk936XkmCYeegTAX8GLWYSD0jd1B6Xw-r2JZeFs-3NTmrSGCaCWCOxVcA';
const IMG_FOOD =
  'https://lh3.googleusercontent.com/aida/ALJJyrCoVAE4_oHDYw3ZpOfzDA9A_N09Mh7PajCHyG3Wdv7FGZftEV6btczZtgOi8xCiQIunsLRPcALA0G2mnkRlBViyppbkAvvnjVTaU_Ff9iFB0Thgtiflhxdx20oQ3OhMxRkPSOg6pfnlxfKn_nX0qcs_U2XpkWr1MdUMQMC_Crr2Jts6IYEERRJDq-R2mpT6PiXIjCJ26GL6cpCwomWCar1LmlJ4CApyitRfJ8y3r4WavC8Ezh5H5ZlIet0';
const IMG_SPORTS =
  'https://lh3.googleusercontent.com/aida/ALJJyrBtSXZ2_WFLsvlvZfEqvxZZtIGbiAJd2Cu5cue6KsFIxLjwj-7i5I3Yj5wWqtiHQUmxgdoWeGYh6tTMJcX1aFF0eMw01Oe7JEC12ZAo576dzQS4nD9rQNqolNOLgaPRv7YZ05MYkX88yLJT8C5csK-o_iWTK2LInqbis-xjCYC1m6PEArgbD4TxSSCqd1FPRn4iake9p-t65GEe22MNOWBUTL-O6StFe9lgxwmrZeii-o1vD6zx2w';
const IMG_WORKSHOP =
  'https://lh3.googleusercontent.com/aida/ALJJyrB_VfkSHwwf8PdvHdccnftjmiRmC2JCvjpK6o7R0-oEa0mGXu9oisGKxjH7xgz16SD3LSZd4S0pr6kBS8UZTWUQmwHeUnd1DSqjSq-gzLEa2dIcy9ttB3p0J8mhsntm5G4GXsPpMrRUuvdtVuEdf6fnemZUbV6UjVju0L9EFlcHAIIUNdnmPvRpXuk8eAtqr_YhLA-ZngLlytgI9NOUdljgXQsJzCzYi-dHcFy_54cxuCBNDdI';
const IMG_TECH =
  'https://lh3.googleusercontent.com/aida/ALJJyrDuVXHtYwtmE4iG1-IFBSV_KNj5X6tku5Hj7Ch9clVMVRdenNylULcyUCxpe8i6MBHJVJHsQcmaG0w49u2Pqc1PDO98ZTwUVcbufIQ2KJq4mL9v5JxzFodmjNSrell33XHa6rjX-P_jUZhTdYtW89nMK_x29YnaCMgsHUd247FE3RZHBFAhji26RunFPkv3vXy1fc15ySk4iCCtC1vL971lISZUliVhiCtTH_ZDsV-eWQBRFZ6vgTB83w';
const IMG_INDIE =
  'https://lh3.googleusercontent.com/aida/ALJJyrALwH6vPvbqeMVDMBDWbZxP3vAD7RxaSi3px4Dj_O-kud2Y_kHjcyBWfQF9JOKwZ0RtlBMwidXPN9Dq5HtJHw9_mki5-L-WhCRAo2Cea4A5m7EkWNeJttlhHux-jnjgu0w994kXTPM0nlXJP92oLUHwHxxZLV2Lf0HKwxhAmHdJdDgG8h--nfwrt5EmlgJOcnpt5xpPAx1Wk1kD8nzloHiq5-7eiKGaFsOkWdVyB_Dhu5w3x8k-WvEo';

async function seed() {
  console.log('Connecting to Neon PostgreSQL...');
  await prisma.$connect();

  const existingUsers = await prisma.user.count();
  if (existingUsers > 0 && process.env.FORCE_SEED !== '1') {
    console.log('Database already contains data; skipping destructive reset. Set FORCE_SEED=1 to reset & seed.');
    process.exit(0);
  }

  // Clear PostgreSQL tables in FK order
  await prisma.moderationReport.deleteMany();
  await prisma.review.deleteMany();
  await prisma.seatReservation.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.platformConfig.deleteMany();
  await prisma.adminAuditLog.deleteMany();
  await prisma.refund.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.ticket.deleteMany();
  await prisma.booking.deleteMany();
  await prisma.wishlistItem.deleteMany();
  await prisma.promoCode.deleteMany();
  await prisma.payout.deleteMany();
  await prisma.event.deleteMany();
  await prisma.organizerProfile.deleteMany();
  await prisma.user.deleteMany();

  const demoPass = process.env.SEED_USER_PASSWORD || crypto.randomBytes(12).toString('base64url');
  const adminPass = process.env.SEED_ADMIN_PASSWORD || crypto.randomBytes(14).toString('base64url');
  const adminTotpSecret =
    process.env.SEED_ADMIN_TOTP_SECRET ||
    Array.from(crypto.randomBytes(20))
      .map((b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[b % 32])
      .join('');
  const passHash = await bcrypt.hash(demoPass, 10);
  const adminHash = await bcrypt.hash(adminPass, 10);

  const aarav = await prisma.user.create({
    data: {
      name: 'Aarav Sharma',
      email: 'aarav@eventghuru.in',
      phone: '+91 98401 22456',
      passwordHash: passHash,
      role: 'USER',
      city: 'Chennai',
      interests: ['Concerts', 'Comedy', 'Food Festivals', 'Tech & Meetups'],
      savedAttendees: [
        { name: 'Aarav Sharma', email: 'aarav@eventghuru.in', phone: '+91 98401 22456' },
        { name: 'Meera Krishnan', email: 'meera.k@example.com', phone: '+91 98409 88120' },
      ],
      ghuruCoins: 340,
    },
  });

  const karthik = await prisma.user.create({
    data: {
      name: 'Karthik Subramanian',
      email: 'karthik@eventghuru.in',
      phone: '+91 98410 55412',
      passwordHash: passHash,
      role: 'USER',
      city: 'Chennai',
      interests: ['Sports', 'Concerts'],
      ghuruCoins: 180,
    },
  });

  const orgUser = await prisma.user.create({
    data: {
      name: 'Vikramaditya Nair',
      email: 'organizer@eventghuru.in',
      phone: '+91 98840 11223',
      passwordHash: passHash,
      role: 'ORGANIZER',
      city: 'Chennai',
      interests: ['Concerts', 'Comedy'],
      ghuruCoins: 500,
    },
  });

  const pulseUser = await prisma.user.create({
    data: {
      name: 'Rohan Deshmukh',
      email: 'pulse@eventghuru.in',
      phone: '+91 98200 77889',
      passwordHash: passHash,
      role: 'ORGANIZER',
      city: 'Mumbai',
    },
  });

  await prisma.user.create({
    data: {
      name: 'Ananya Rao',
      email: 'admin@eventghuru.in',
      phone: '+91 99000 10001',
      passwordHash: adminHash,
      role: 'ADMIN',
      city: 'Bengaluru',
      twoFactorEnabled: true,
      twoFactorSecret: adminTotpSecret,
      adminSubRole: 'SUPER_ADMIN',
      adminPermissions: ['*'],
    },
  });

  const orgProfile = await prisma.organizerProfile.create({
    data: {
      userId: orgUser.id,
      brandName: 'Noise & Grains Live',
      legalName: 'Noise and Grains Entertainment Pvt Ltd',
      city: 'Chennai',
      categoryFocus: 'Concerts',
      gstin: '33AAACN4821F1Z5',
      pan: 'AAACN4821F',
      bankName: 'HDFC Bank',
      bankHolderName: 'Noise and Grains Entertainment Pvt Ltd',
      bankAccountNumber: '50200044114821',
      bankAccountLast4: '4821',
      ifsc: 'HDFC0000142',
      bankVerified: true,
      kycStatus: 'VERIFIED',
      featuredBadge: true,
      commissionRate: 8.0,
      documents: {
        create: [
          { docType: 'PAN', label: 'Company PAN Card', documentNumber: 'AAACN4821F', fileName: 'pan-noise-grains.svg', storageKey: 'kyc/org1/pan', status: 'APPROVED' },
          { docType: 'GSTIN', label: 'GST Registration Certificate', documentNumber: '33AAACN4821F1Z5', fileName: 'gst-noise-grains.svg', storageKey: 'kyc/org1/gst', status: 'APPROVED' },
          { docType: 'BUSINESS_REGISTRATION', label: 'Certificate of Incorporation', documentNumber: 'CIN-TN-2021-014', fileName: 'coi-noise-grains.svg', storageKey: 'kyc/org1/coi', status: 'APPROVED' },
          { docType: 'ADDRESS_PROOF', label: 'Registered Office Utility Bill', fileName: 'addr-noise-grains.svg', storageKey: 'kyc/org1/addr', status: 'APPROVED' },
          { docType: 'BANK_PROOF', label: 'Cancelled Cheque (HDFC 4821)', documentNumber: 'HDFC0000142', fileName: 'bank-noise-grains.svg', storageKey: 'kyc/org1/bank', status: 'APPROVED' },
          { docType: 'AUTHORISED_PERSON_ID', label: 'Authorised Signatory ID', fileName: 'id-vikram.svg', storageKey: 'kyc/org1/authid', status: 'APPROVED' },
        ],
      },
    },
  });

  await prisma.organizerProfile.create({
    data: {
      userId: pulseUser.id,
      brandName: 'Pulse Collective Pvt Ltd',
      legalName: 'Pulse Collective Experiences LLP',
      city: 'Mumbai',
      categoryFocus: 'Concerts',
      gstin: '27AAACP9912K1Z8',
      pan: 'AAACP9912K',
      bankName: 'ICICI Bank',
      bankHolderName: 'Pulse Collective Experiences LLP',
      bankAccountNumber: '00040511227740',
      bankAccountLast4: '7740',
      ifsc: 'ICIC0000391',
      bankVerified: false,
      kycStatus: 'PENDING',
      commissionRate: 8.0,
      documents: {
        create: [
          { docType: 'PAN', label: 'LLP PAN Card', documentNumber: 'AAACP9912K', fileName: 'pan-pulse.svg', storageKey: 'kyc/org2/pan', status: 'PENDING' },
          { docType: 'GSTIN', label: 'GST Certificate', documentNumber: '27AAACP9912K1Z8', fileName: 'gst-pulse.svg', storageKey: 'kyc/org2/gst', status: 'PENDING' },
          { docType: 'BUSINESS_REGISTRATION', label: 'LLP Agreement', fileName: 'llp-pulse.svg', storageKey: 'kyc/org2/coi', status: 'PENDING' },
          { docType: 'ADDRESS_PROOF', label: 'Mumbai Studio Lease', fileName: 'addr-pulse.svg', storageKey: 'kyc/org2/addr', status: 'PENDING' },
          { docType: 'BANK_PROOF', label: 'Cancelled Cheque (ICICI 7740)', documentNumber: 'ICIC0000391', fileName: 'bank-pulse.svg', storageKey: 'kyc/org2/bank', status: 'PENDING' },
          { docType: 'AUTHORISED_PERSON_ID', label: 'Authorised Person ID (Rohan)', fileName: 'id-rohan.svg', storageKey: 'kyc/org2/authid', status: 'PENDING' },
        ],
      },
    },
  });

  await prisma.payout.createMany({
    data: [
      {
        organizerId: orgProfile.id,
        payoutRef: 'PAY-EG-2026-114',
        amountInr: 412500,
        periodLabel: '01 Dec – 07 Dec 2026',
        status: 'PAID',
        settledAt: new Date(Date.now() - 6 * 86400000),
      },
      {
        organizerId: orgProfile.id,
        payoutRef: 'PAY-EG-2026-121',
        amountInr: 84500,
        periodLabel: '14 Dec – 20 Dec 2026',
        status: 'SCHEDULED',
      },
    ],
  });

  // PlatformConfig in PostgreSQL
  await prisma.platformConfig.create({
    data: {
      key: 'default',
      commissionPercent: 8.0,
      convenienceFeePercent: 6.5,
      gstPercent: 18.0,
      activeCities: [
        { name: 'Chennai', eventCount: 0, active: true },
        { name: 'Bengaluru', eventCount: 0, active: true },
        { name: 'Mumbai', eventCount: 0, active: true },
        { name: 'Delhi NCR', eventCount: 0, active: true },
        { name: 'Hyderabad', eventCount: 0, active: true },
        { name: 'Pune', eventCount: 0, active: true },
      ],
      activeCategories: [
        { name: 'Concerts', icon: 'music_note', count: 0, active: true },
        { name: 'Comedy', icon: 'theater_comedy', count: 0, active: true },
        { name: 'Food Festivals', icon: 'restaurant', count: 0, active: true },
        { name: 'Sports', icon: 'sports_cricket', count: 0, active: true },
        { name: 'Workshops', icon: 'palette', count: 0, active: true },
        { name: 'Tech & Meetups', icon: 'terminal', count: 0, active: true },
        { name: 'Arts & Culture', icon: 'museum', count: 0, active: true },
      ],
      featuredBannerSlots: [
        { slot: 'Hero Spotlight', eventTitle: 'Anirudh Live in Concert — Hukum World Tour', city: 'Chennai', active: true },
        { slot: 'Weekend Headliner', eventTitle: 'Sunburn Arena: Martin Garrix Live', city: 'Bengaluru', active: true },
      ],
      adminRoles: [
        { role: 'Super Admin', members: 2, permissions: ['ALL'] },
        { role: 'Trust & Safety', members: 4, permissions: ['APPROVALS', 'MODERATION'] },
        { role: 'Finance Ops', members: 3, permissions: ['PAYMENTS', 'REFUNDS', 'PAYOUTS'] },
      ],
    },
  });

  // Seed Events in PostgreSQL
  const anirudhEvent = await prisma.event.create({
    data: {
    slug: 'anirudh-live-in-concert-chennai',
    title: 'Anirudh Live in Concert — Hukum World Tour',
    subtitle: '3-hour live stadium audio-visual spectacle with full ensemble & surprise guest artists',
    category: 'Concerts',
    moodTags: ['This Weekend', 'Date Night', 'Trending'],
    city: 'Chennai',
    neighborhood: 'Nandanam',
    venueName: 'YMCA Grounds, Nandanam',
    address: 'Anna Salai, Nandanam, Chennai, Tamil Nadu 600035',
    distanceKm: 2.4,
    lat: 13.0285,
    lng: 80.2403,
    coverImage: IMG_CONCERT,
    galleryImages: [IMG_CONCERT, IMG_INDIE, IMG_FOOD],
    dateBadge: 'SUN • 20 DEC',
    dateDisplay: 'Sun, 20 Dec 2026 • 6:30 PM IST',
    startAt: new Date(Date.now() + 2 * 86400000),
    timeBucket: 'THIS_WEEKEND',
    availabilityStatus: 'FAST_FILLING',
    status: 'LIVE',
    featured: true,
    trending: true,
    reasonTag: 'Featured in Chennai',
    minPriceInr: 1499,
    ratingAvg: 5.0,
    ratingCount: 1,
    organizerPgId: orgUser.id,
    organizerName: 'Noise & Grains Live',
    organizerVerified: true,
    description:
      'Experience Rockstar Anirudh Ravichander performing chart-topping Tamil, Hindi, and Telugu anthems live at YMCA Grounds with custom pyrotechnics, 360-degree L-Acoustics sound, and dedicated F&B zones.',
    highlights: [
      'Instant QR ticket • Free cancellation up to 24 hrs',
      '180-minute non-stop live concert with 30-piece orchestra',
      'Dedicated Women & Family Entry Lanes',
      'Cashless RFID Wristbands at Gold & VIP zones',
    ],
    lineup: [
      { time: '5:00 PM IST', title: 'Gates Open & Pre-Show DJ', subtitle: 'DJ Black & Indie Collective' },
      { time: '6:30 PM IST', title: 'Opening Medley', subtitle: 'Live Brass & Percussion' },
      { time: '7:15 PM IST', title: 'Anirudh Hukum Tour Set', subtitle: 'Main Arena Performance' },
    ],
    transitInfo: {
      metro: 'Nandanam Metro Station (Blue Line) — 350m walk',
      parking: 'Pre-bookable car & two-wheeler parking at Gate 4',
      gatePolicy: 'Gates open at 5:00 PM IST • Valid Govt ID + QR required',
    },
    sessions: [
      {
        sessionId: 'sess-sun-20',
        label: 'Sun, 20 Dec • 6:30 PM IST',
        dateLabel: 'SUN • 20 DEC',
        timeLabel: '6:30 PM IST',
        hasSeatMap: true,
        seatsAvailable: 42,
      },
      {
        sessionId: 'sess-mon-21',
        label: 'Mon, 21 Dec • 7:00 PM IST (Encore)',
        dateLabel: 'MON • 21 DEC',
        timeLabel: '7:00 PM IST',
        hasSeatMap: true,
        seatsAvailable: 60,
      },
    ],
    ticketTiers: [
      {
        tierId: 'tier-early',
        name: 'Early Bird General',
        description: 'Standing zone access behind Gold barricade',
        priceInr: 1499,
        originalPriceInr: 1999,
        capacity: 500,
        sold: 485,
        perks: ['Instant QR entry', 'General food court access'],
        status: 'FAST_FILLING',
      },
      {
        tierId: 'tier-gold',
        name: 'Gold Zone',
        description: 'Reserved seated & elevated front-of-house viewing',
        priceInr: 2999,
        capacity: 300,
        sold: 210,
        perks: ['Numbered seats', 'Fast-track Gate 2 entry', 'Dedicated F&B counter'],
        status: 'AVAILABLE',
      },
      {
        tierId: 'tier-vip',
        name: 'VIP Lounge Pass',
        description: 'Front-stage deck, air-conditioned lounge & valet parking',
        priceInr: 5499,
        capacity: 120,
        sold: 88,
        perks: ['Front-stage deck', '2 complimentary beverages', 'Valet parking included'],
        status: 'FAST_FILLING',
      },
    ],
    addOns: [
      { addOnId: 'addon-park', name: 'Pre-booked Car Parking (Gate 4)', description: 'Guaranteed bay near entry', priceInr: 250 },
      { addOnId: 'addon-merch', name: 'Official Hukum Tour Tee', description: 'Collect at merch booth', priceInr: 699 },
    ],
    },
  });

  // Create seat map for Anirudh session 1
  const anirudhSeats: Prisma.SeatReservationCreateManyInput[] = [];
  const rows = [
    { row: 'A', tierId: 'tier-vip', section: 'VIP Lounge Pass', priceInr: 5499 },
    { row: 'B', tierId: 'tier-gold', section: 'Gold Zone', priceInr: 2999 },
    { row: 'C', tierId: 'tier-gold', section: 'Gold Zone', priceInr: 2999 },
    { row: 'D', tierId: 'tier-early', section: 'Early Bird General', priceInr: 1499 },
  ];
  for (const r of rows) {
    for (let n = 1; n <= 10; n++) {
      const seatId = `${r.row}${n}`;
      const isBooked = (r.row === 'B' && (n === 1 || n === 2 || n === 3 || n === 4)) || (r.row === 'A' && n <= 2);
      anirudhSeats.push({
        eventId: anirudhEvent.id,
        sessionId: 'sess-sun-20',
        seatId,
        section: r.section,
        tierId: r.tierId,
        row: r.row,
        number: n,
        priceInr: r.priceInr,
        status: isBooked ? 'BOOKED' : 'AVAILABLE',
      });
    }
  }
  await prisma.seatReservation.createMany({ data: anirudhSeats });

  const alexEvent = await prisma.event.create({
    data: {
    slug: 'alexander-babu-live-chennai',
    title: 'Stand-up: Alexander Babu Live — Alex in Wonderland',
    subtitle: 'Bilingual musical stand-up special packed with nostalgia & acoustic wit',
    category: 'Comedy',
    moodTags: ['This Weekend', 'Date Night', 'Family Friendly'],
    city: 'Chennai',
    neighborhood: 'Alwarpet',
    venueName: 'The Music Academy, Alwarpet',
    address: '168 TTK Road, Alwarpet, Chennai 600014',
    distanceKm: 3.1,
    lat: 13.0319,
    lng: 80.2546,
    coverImage: IMG_COMEDY,
    dateBadge: 'SAT • 19 DEC',
    dateDisplay: 'Sat, 19 Dec 2026 • 7:30 PM IST',
    startAt: new Date(Date.now() + 3 * 86400000),
    timeBucket: 'THIS_WEEKEND',
    availabilityStatus: 'AVAILABLE',
    status: 'LIVE',
    featured: true,
    trending: true,
    reasonTag: 'Popular in Alwarpet',
    minPriceInr: 799,
    ratingAvg: 5.0,
    ratingCount: 1,
    organizerPgId: orgUser.id,
    organizerName: 'Noise & Grains Live',
    organizerVerified: true,
    description:
      'Alexander Babu returns home to Chennai with his signature blend of classical music, storytelling, and observational comedy.',
    highlights: ['Clean family-friendly humor', 'Acoustic theatre acoustics', 'Instant QR entry'],
    sessions: [
      { sessionId: 'sess-alex-1', label: 'Sat, 19 Dec • 7:30 PM IST', dateLabel: 'SAT • 19 DEC', timeLabel: '7:30 PM IST', hasSeatMap: true, seatsAvailable: 80 },
    ],
    ticketTiers: [
      { tierId: 'tier-balcony', name: 'Balcony', description: 'Elevated clear view', priceInr: 799, capacity: 200, sold: 112, perks: ['Numbered seat'], status: 'AVAILABLE' },
      { tierId: 'tier-orchestra', name: 'Orchestra Front', description: 'Rows A–F close to stage', priceInr: 1499, capacity: 100, sold: 74, perks: ['Front rows', 'Express entry'], status: 'FAST_FILLING' },
    ],
    },
  });

  const moreEvents = await prisma.event.createManyAndReturn({
    data: [
    {
      slug: 'chennai-food-truck-festival',
      title: 'Chennai Food Truck Festival',
      subtitle: '45+ artisan food trucks, live indie bands & craft mocktail bars',
      category: 'Food Festivals',
      moodTags: ['This Weekend', 'Family Friendly', 'Under ₹499'],
      city: 'Chennai',
      neighborhood: 'Island Grounds',
      venueName: 'Island Grounds, Chennai',
      address: 'Pallavan Salai, Chennai 600009',
      distanceKm: 4.8,
      lat: 13.0772,
      lng: 80.2768,
      coverImage: IMG_FOOD,
      dateBadge: 'SAT–SUN • 19–20 DEC',
      dateDisplay: 'Sat–Sun, 19–20 Dec 2026 • 4:00 PM IST',
      startAt: new Date(Date.now() + 4 * 86400000),
      timeBucket: 'THIS_WEEKEND',
      availabilityStatus: 'AVAILABLE',
      status: 'LIVE',
      trending: true,
      reasonTag: 'Great for weekend outings',
      minPriceInr: 299,
      ratingAvg: 0,
      ratingCount: 0,
      organizerPgId: orgUser.id,
      organizerName: 'Noise & Grains Live',
      organizerVerified: true,
      description: 'Two evenings of street-gourmet food trucks, dessert pop-ups, and live acoustic performances.',
      sessions: [{ sessionId: 'sess-food-1', label: 'Sat, 19 Dec • 4:00 PM IST', dateLabel: 'SAT • 19 DEC', timeLabel: '4:00 PM IST', hasSeatMap: false, seatsAvailable: 400 }],
      ticketTiers: [
        { tierId: 'tier-entry', name: 'Day Entry Pass', description: 'Full festival grounds access', priceInr: 299, capacity: 800, sold: 410, perks: ['Free welcome drink'], status: 'AVAILABLE' },
      ],
    },
    {
      slug: 'ipl-fan-screening-carnival-chennai',
      title: 'IPL Fan Screening Carnival — CSK vs MI',
      subtitle: '40ft LED stadium screen, dhol beats & whistle podu fan zone',
      category: 'Sports',
      moodTags: ['Tonight', 'Under ₹499', 'Trending'],
      city: 'Chennai',
      neighborhood: 'Royapettah',
      venueName: 'Express Avenue Amphitheatre, Royapettah',
      address: 'Whites Rd, Royapettah, Chennai 600014',
      distanceKm: 1.9,
      lat: 13.0587,
      lng: 80.2641,
      coverImage: IMG_SPORTS,
      dateBadge: 'TONIGHT • 7:00 PM',
      dateDisplay: 'Tomorrow • 7:00 PM IST',
      startAt: new Date(Date.now() + 1 * 86400000),
      timeBucket: 'TONIGHT',
      availabilityStatus: 'FAST_FILLING',
      status: 'LIVE',
      featured: true,
      reasonTag: 'Matchday screening',
      minPriceInr: 499,
      ratingAvg: 0,
      ratingCount: 0,
      organizerPgId: orgUser.id,
      organizerName: 'Noise & Grains Live',
      organizerVerified: true,
      description: 'Cheer every boundary with 1,500 fans in front of a massive outdoor cinema LED wall.',
      sessions: [{ sessionId: 'sess-ipl-1', label: 'Tonight • 7:00 PM IST', dateLabel: 'TONIGHT', timeLabel: '7:00 PM IST', hasSeatMap: false, seatsAvailable: 95 }],
      ticketTiers: [
        { tierId: 'tier-fan', name: 'Fan Stand Pass', description: 'Includes ₹200 F&B voucher', priceInr: 499, capacity: 400, sold: 335, perks: ['₹200 F&B credit', 'Jersey face paint'], status: 'FAST_FILLING' },
      ],
    },
    {
      slug: 'pottery-painting-weekend-bengaluru',
      title: 'Pottery & Painting Weekend Workshop',
      subtitle: 'Hands-on wheel throwing & ceramic glazing with artisan mentors',
      category: 'Workshops',
      moodTags: ['Date Night', 'This Weekend', 'Family Friendly'],
      city: 'Bengaluru',
      neighborhood: 'Indiranagar',
      venueName: 'Indiranagar Clay Studio, 100ft Rd',
      address: '12th Main, Indiranagar, Bengaluru 560038',
      distanceKm: 1.4,
      lat: 12.9716,
      lng: 77.6412,
      coverImage: IMG_WORKSHOP,
      dateBadge: 'SAT • 19 DEC',
      dateDisplay: 'Sat, 26 Dec 2026 • 11:00 AM IST',
      startAt: new Date(Date.now() + 5 * 86400000),
      timeBucket: 'THIS_WEEKEND',
      availabilityStatus: 'AVAILABLE',
      status: 'LIVE',
      reasonTag: 'Beginner friendly • Materials included',
      minPriceInr: 999,
      ratingAvg: 0,
      ratingCount: 0,
      organizerPgId: orgUser.id,
      organizerName: 'Noise & Grains Live',
      organizerVerified: true,
      transitInfo: {
        metro: 'Indiranagar Metro Station (Purple Line) — 450m walk',
        parking: 'Street & studio visitor bays',
        gatePolicy: 'Doors open 15 minutes prior to session',
      },
      description: 'Take home your own glazed ceramic mug in this cozy 2.5-hour guided pottery session.',
      sessions: [{ sessionId: 'sess-pot-1', label: 'Sat, 19 Dec • 11:00 AM IST', dateLabel: 'SAT • 19 DEC', timeLabel: '11:00 AM IST', hasSeatMap: false, seatsAvailable: 18 }],
      ticketTiers: [
        { tierId: 'tier-solo', name: 'Solo Maker Pass', description: 'All clay, wheel & firing included', priceInr: 999, capacity: 25, sold: 16, perks: ['All materials', 'Filter coffee included'], status: 'AVAILABLE' },
      ],
    },
    {
      slug: 'techconf-india-ai-summit-hyderabad',
      title: 'TechConf India: AI Builders Summit',
      subtitle: 'Full-stack LLM engineering talks, live demos & founder networking',
      category: 'Tech & Meetups',
      moodTags: ['Free Events', 'This Month'],
      city: 'Hyderabad',
      neighborhood: 'Madhapur',
      venueName: 'HITEX Exhibition Centre, Madhapur',
      address: 'HITEX Rd, Jubilee Hills / Madhapur, Hyderabad 500084',
      distanceKm: 3.6,
      lat: 17.4694,
      lng: 78.3746,
      coverImage: IMG_TECH,
      dateBadge: 'SUN • 27 DEC',
      dateDisplay: 'Sun, 27 Dec 2026 • 9:30 AM IST',
      startAt: new Date(Date.now() + 7 * 86400000),
      timeBucket: 'THIS_MONTH',
      availabilityStatus: 'AVAILABLE',
      status: 'LIVE',
      reasonTag: 'Free community pass',
      minPriceInr: 0,
      ratingAvg: 0,
      ratingCount: 0,
      organizerPgId: orgUser.id,
      organizerName: 'Noise & Grains Live',
      organizerVerified: true,
      transitInfo: {
        metro: 'HITEC City Metro Station — 1.2 km shuttle',
        parking: 'Multi-level HITEX visitor parking',
        gatePolicy: 'Registration desk opens at 8:30 AM IST',
      },
      description: 'A full-day developer conference covering production RAG, PostgreSQL architectures, and UI craft.',
      sessions: [{ sessionId: 'sess-tech-1', label: 'Sun, 27 Dec • 9:30 AM IST', dateLabel: 'SUN • 27 DEC', timeLabel: '9:30 AM IST', hasSeatMap: false, seatsAvailable: 200 }],
      ticketTiers: [
        { tierId: 'tier-free', name: 'Community Pass (Free)', description: 'Keynotes & expo hall', priceInr: 0, capacity: 500, sold: 320, perks: ['Instant QR badge'], status: 'AVAILABLE' },
      ],
    },
    {
      slug: 'bandra-sunset-indie-night-mumbai',
      title: 'Bandra Sunset Indie Acoustic Night',
      subtitle: 'When Chai Met Toast & Prateek Kuhad tribute by the sea',
      category: 'Concerts',
      moodTags: ['Date Night', 'This Weekend'],
      city: 'Mumbai',
      neighborhood: 'Bandra West',
      venueName: 'Carter Road Amphitheatre, Bandra West',
      address: 'Carter Rd, Bandra West, Mumbai 400050',
      distanceKm: 2.1,
      lat: 19.0644,
      lng: 72.8226,
      coverImage: IMG_INDIE,
      dateBadge: 'SAT • 19 DEC',
      dateDisplay: 'Fri, 25 Dec 2026 • 6:00 PM IST',
      startAt: new Date(Date.now() + 6 * 86400000),
      timeBucket: 'THIS_WEEKEND',
      availabilityStatus: 'ALMOST_SOLD_OUT',
      status: 'LIVE',
      trending: true,
      reasonTag: 'Only 14 passes left',
      minPriceInr: 699,
      ratingAvg: 0,
      ratingCount: 0,
      organizerPgId: pulseUser.id,
      organizerName: 'Pulse Collective Pvt Ltd',
      organizerVerified: false,
      transitInfo: {
        metro: 'Bandra Railway Station / Western Line — 2.0 km',
        parking: 'Limited coastal pay-and-park nearby',
        gatePolicy: 'Gates open at 5:15 PM IST',
      },
      description: 'Golden-hour indie acoustic sets overlooking the Arabian Sea in Bandra West.',
      sessions: [{ sessionId: 'sess-mum-1', label: 'Sat, 19 Dec • 6:00 PM IST', dateLabel: 'SAT • 19 DEC', timeLabel: '6:00 PM IST', hasSeatMap: false, seatsAvailable: 14 }],
      ticketTiers: [
        { tierId: 'tier-lawn', name: 'Sea-View Lawn Pass', description: 'Open lawn acoustic seating', priceInr: 699, capacity: 250, sold: 236, perks: ['Beanbag seating'], status: 'FAST_FILLING' },
      ],
    },
    {
      slug: 'hauz-khas-heritage-sufi-delhi',
      title: 'Hauz Khas Heritage Sufi Evening',
      subtitle: 'Qawwali under the stars with curated artisanal chai & kebabs',
      category: 'Arts & Culture',
      moodTags: ['Date Night', 'Family Friendly'],
      city: 'Delhi NCR',
      neighborhood: 'Hauz Khas',
      venueName: 'Hauz Khas Heritage Lawns',
      address: 'Hauz Khas Village, New Delhi 110016',
      distanceKm: 2.8,
      lat: 28.5535,
      lng: 77.1942,
      coverImage: IMG_INDIE,
      dateBadge: 'SUN • 20 DEC',
      dateDisplay: 'Sun, 27 Dec 2026 • 7:00 PM IST',
      startAt: new Date(Date.now() + 8 * 86400000),
      timeBucket: 'THIS_WEEKEND',
      availabilityStatus: 'AVAILABLE',
      status: 'LIVE',
      reasonTag: 'Curated cultural evening',
      minPriceInr: 899,
      ratingAvg: 0,
      ratingCount: 0,
      organizerPgId: orgUser.id,
      organizerName: 'Noise & Grains Live',
      organizerVerified: true,
      transitInfo: {
        metro: 'Hauz Khas Metro Station (Yellow/Magenta Line) — 600m walk',
        parking: 'Municipal valet parking at Hauz Khas entrance',
        gatePolicy: 'Gates open at 6:15 PM IST',
      },
      description: 'Soulful live Sufi qawwali ensemble in an intimate candlelit heritage courtyard.',
      sessions: [{ sessionId: 'sess-del-1', label: 'Sun, 20 Dec • 7:00 PM IST', dateLabel: 'SUN • 20 DEC', timeLabel: '7:00 PM IST', hasSeatMap: false, seatsAvailable: 65 }],
      ticketTiers: [
        { tierId: 'tier-courtyard', name: 'Courtyard Cushion Pass', description: 'Includes kulhad chai', priceInr: 899, capacity: 150, sold: 85, perks: ['Welcome kulhad chai'], status: 'AVAILABLE' },
      ],
    },
    {
      slug: 'midnight-techno-warehouse-ecr',
      title: 'Midnight Techno Warehouse — ECR',
      subtitle: 'Underground electronic showcase (Pending Safety & Sound Permit Review)',
      category: 'Concerts',
      moodTags: ['Tonight'],
      city: 'Chennai',
      neighborhood: 'ECR',
      venueName: 'East Coast Warehouse Studio, Neelankarai',
      address: 'East Coast Rd, Chennai 600115',
      distanceKm: 9.2,
      lat: 12.9482,
      lng: 80.2589,
      coverImage: IMG_CONCERT,
      dateBadge: 'FRI • 25 DEC',
      dateDisplay: 'Fri, 25 Dec 2026 • 10:00 PM IST',
      startAt: new Date(Date.now() + 9 * 86400000),
      timeBucket: 'THIS_MONTH',
      availabilityStatus: 'AVAILABLE',
      status: 'PENDING_APPROVAL',
      reasonTag: 'Pending Admin Approval',
      minPriceInr: 1299,
      ratingAvg: 0,
      ratingCount: 0,
      organizerPgId: pulseUser.id,
      organizerName: 'Pulse Collective Pvt Ltd',
      organizerVerified: false,
      description: 'Late-night warehouse electronic set awaiting final fire NOC & police decibel clearance verification.',
      sessions: [{ sessionId: 'sess-ecr-1', label: 'Fri, 25 Dec • 10:00 PM IST', dateLabel: 'FRI • 25 DEC', timeLabel: '10:00 PM IST', hasSeatMap: false, seatsAvailable: 300 }],
      ticketTiers: [
        { tierId: 'tier-rave', name: 'Early Entry', description: 'Entry before 11 PM', priceInr: 1299, capacity: 300, sold: 0, perks: ['Instant QR'], status: 'AVAILABLE' },
      ],
    },
    ],
  });

  // Promo codes in PostgreSQL
  await prisma.promoCode.createMany({
    data: [
      {
        code: 'GHURU100',
        organizerId: orgProfile.id,
        discountType: 'FLAT',
        discountValue: 100,
        minOrderInr: 499,
        usageLimit: 1000,
        usedCount: 142,
      },
      {
        code: 'EARLY15',
        organizerId: orgProfile.id,
        discountType: 'PERCENT',
        discountValue: 15,
        maxDiscountInr: 500,
        minOrderInr: 999,
        usageLimit: 500,
        usedCount: 64,
      },
    ],
  });

  // Sample Booking + Tickets + Payment for Aarav Sharma (Anirudh Live)
  const booking1 = await prisma.booking.create({
    data: {
      bookingCode: 'EG-84920A',
      userId: aarav.id,
      eventMongoId: anirudhEvent.id,
      organizerPgId: orgUser.id,
      eventTitle: anirudhEvent.title,
      city: anirudhEvent.city,
      venueName: anirudhEvent.venueName,
      sessionLabel: 'Sun, 20 Dec • 6:30 PM IST',
      sessionDate: anirudhEvent.dateDisplay,
      status: 'CONFIRMED',
      subtotalInr: 5998,
      convenienceFeeInr: 390,
      gstInr: 70,
      discountInr: 100,
      totalInr: 6358,
      commissionRateApplied: 8.0,
      commissionInr: 480,
      promoCode: 'GHURU100',
      attendeeName: 'Aarav Sharma',
      attendeeEmail: 'aarav@eventghuru.in',
      attendeePhone: '+91 98401 22456',
      attendeesJson: [
        { name: 'Aarav Sharma', seat: 'B3' },
        { name: 'Meera Krishnan', seat: 'B4' },
      ],
      tickets: {
        create: [
          {
            ticketCode: 'EG-84920A-T1',
            qrPayload: JSON.stringify({ v: 1, bookingCode: 'EG-84920A', ticketCode: 'EG-84920A-T1', seat: 'B3' }),
            tierName: 'Gold Zone',
            seatLabel: 'B3',
            holderName: 'Aarav Sharma',
            priceInr: 2999,
            status: 'VALID',
          },
          {
            ticketCode: 'EG-84920A-T2',
            qrPayload: JSON.stringify({ v: 1, bookingCode: 'EG-84920A', ticketCode: 'EG-84920A-T2', seat: 'B4' }),
            tierName: 'Gold Zone',
            seatLabel: 'B4',
            holderName: 'Meera Krishnan',
            priceInr: 2999,
            status: 'VALID',
          },
        ],
      },
      payments: {
        create: {
          userId: aarav.id,
          txnRef: 'RZP_992014_UPI',
          razorpayOrderId: 'order_992014Anirudh',
          razorpayPaymentId: 'pay_992014AnirudhUPI',
          utrReference: 'UTR435199201411',
          bankCode: 'GPAY',
          method: 'UPI',
          provider: 'Google Pay UPI',
          amountInr: 6358,
          status: 'CAPTURED',
          webhookConfirmedAt: new Date(),
          reconciliationStatus: 'MATCHED',
        },
      },
    },
  });

  // Past booking for Alexander Babu + pending refund for Karthik
  const booking2 = await prisma.booking.create({
    data: {
      bookingCode: 'EG-71042C',
      userId: aarav.id,
      eventMongoId: alexEvent.id,
      organizerPgId: orgUser.id,
      eventTitle: alexEvent.title,
      city: alexEvent.city,
      venueName: alexEvent.venueName,
      sessionLabel: 'Sat, 19 Dec • 7:30 PM IST',
      sessionDate: alexEvent.dateDisplay,
      status: 'CONFIRMED',
      subtotalInr: 799,
      convenienceFeeInr: 52,
      gstInr: 9,
      discountInr: 0,
      totalInr: 860,
      commissionRateApplied: 8.0,
      commissionInr: 64,
      attendeeName: 'Aarav Sharma',
      attendeeEmail: 'aarav@eventghuru.in',
      attendeePhone: '+91 98401 22456',
      tickets: {
        create: [
          {
            ticketCode: 'EG-71042C-T1',
            qrPayload: JSON.stringify({ v: 1, bookingCode: 'EG-71042C', ticketCode: 'EG-71042C-T1', seat: 'Balcony' }),
            tierName: 'Balcony',
            seatLabel: 'Balcony Row D-12',
            holderName: 'Aarav Sharma',
            priceInr: 799,
            status: 'USED',
            checkedInAt: new Date(Date.now() - 86400000),
            gateName: 'Gate 2 — Main Entry',
          },
        ],
      },
      payments: {
        create: [
          {
            userId: aarav.id,
            txnRef: 'RZP_774120_FAIL1',
            razorpayOrderId: 'order_774120Alex',
            razorpayPaymentId: 'pay_774120CardFail',
            bankCode: 'HDFC',
            method: 'CARD',
            provider: 'HDFC Visa Credit',
            amountInr: 860,
            status: 'FAILED',
            failureCode: 'BAD_REQUEST_ERROR',
            failureReason: '3DS OTP authentication cancelled by customer',
            plainFailureReason: 'Card 3D-Secure / OTP authentication was cancelled or failed.',
            attemptNumber: 1,
            paidAt: new Date(Date.now() - 86500000),
          },
          {
            userId: aarav.id,
            txnRef: 'RZP_774120_CARD',
            razorpayOrderId: 'order_774120Alex',
            razorpayPaymentId: 'pay_774120CardOK',
            utrReference: 'RRN435177412098',
            bankCode: 'HDFC',
            method: 'CARD',
            provider: 'HDFC Visa Credit',
            amountInr: 860,
            status: 'CAPTURED',
            attemptNumber: 2,
            webhookConfirmedAt: new Date(Date.now() - 86400000),
            reconciliationStatus: 'MATCHED',
          },
        ],
      },
    },
  });

  const karthikBooking = await prisma.booking.create({
    data: {
      bookingCode: 'EG-66219K',
      userId: karthik.id,
      eventMongoId: alexEvent.id,
      organizerPgId: orgUser.id,
      eventTitle: alexEvent.title,
      city: alexEvent.city,
      venueName: alexEvent.venueName,
      sessionLabel: 'Sat, 19 Dec • 7:30 PM IST',
      sessionDate: alexEvent.dateDisplay,
      status: 'CONFIRMED',
      subtotalInr: 1499,
      convenienceFeeInr: 97,
      gstInr: 17,
      discountInr: 0,
      totalInr: 1613,
      commissionRateApplied: 8.0,
      commissionInr: 120,
      attendeeName: 'Karthik Subramanian',
      attendeeEmail: 'karthik@eventghuru.in',
      attendeePhone: '+91 98410 55412',
      tickets: {
        create: [
          {
            ticketCode: 'EG-66219K-T1',
            qrPayload: JSON.stringify({ v: 1, bookingCode: 'EG-66219K', ticketCode: 'EG-66219K-T1' }),
            tierName: 'Orchestra Front',
            seatLabel: 'B8',
            holderName: 'Karthik Subramanian',
            priceInr: 1499,
            status: 'VALID',
          },
        ],
      },
      payments: {
        create: {
          userId: karthik.id,
          txnRef: 'RZP_662190_UPI',
          razorpayOrderId: 'order_662190Karthik',
          razorpayPaymentId: 'pay_662190KarthikUPI',
          utrReference: 'UTR435166219044',
          bankCode: 'YESB',
          method: 'UPI',
          provider: 'PhonePe UPI',
          amountInr: 1613,
          status: 'CAPTURED',
          reconciliationStatus: 'WEBHOOK_MISSED',
          reconciliationNotes: 'Missing confirmed payment.captured webhook confirmation.',
        },
      },
    },
    include: { payments: true },
  });

  await prisma.refund.create({
    data: {
      bookingId: karthikBooking.id,
      paymentId: karthikBooking.payments[0].id,
      userId: karthik.id,
      amountInr: 1613,
      reason: 'Travel schedule changed — requested within 24-hr free cancellation window',
      policyEligible: true,
      status: 'PENDING',
    },
  });

  // Webhook event logs for payment monitoring & missed webhook replay demo
  await prisma.webhookEvent.createMany({
    data: [
      {
        provider: 'RAZORPAY',
        eventId: 'evt_rzp_992014_captured',
        eventType: 'payment.captured',
        status: 'PROCESSED',
        razorpayOrderId: 'order_992014Anirudh',
        razorpayPaymentId: 'pay_992014AnirudhUPI',
        bookingCode: 'EG-84920A',
        signatureVerified: true,
        payloadJson: {
          event: 'payment.captured',
          payload: { payment: { entity: { id: 'pay_992014AnirudhUPI', order_id: 'order_992014Anirudh', amount: 635800, status: 'captured' } } },
        },
        processedAt: new Date(),
      },
      {
        provider: 'RAZORPAY',
        eventId: 'evt_rzp_662190_missed',
        eventType: 'payment.captured',
        status: 'FAILED',
        paymentId: karthikBooking.payments[0].id,
        razorpayOrderId: 'order_662190Karthik',
        razorpayPaymentId: 'pay_662190KarthikUPI',
        bookingCode: 'EG-66219K',
        signatureVerified: true,
        errorMessage: 'Transient timeout while writing webhook confirmation',
        payloadJson: {
          event: 'payment.captured',
          payload: {
            payment: {
              entity: {
                id: 'pay_662190KarthikUPI',
                order_id: 'order_662190Karthik',
                amount: 161300,
                status: 'captured',
                notes: { bookingCode: 'EG-66219K', paymentId: karthikBooking.payments[0].id },
              },
            },
          },
        },
      },
    ],
  });

  // Wishlist for Aarav
  await prisma.wishlistItem.createMany({
    data: [
      { userId: aarav.id, eventMongoId: alexEvent.id },
      { userId: aarav.id, eventMongoId: moreEvents[0].id },
    ],
  });

  // Reviews in PostgreSQL
  await prisma.review.createMany({
    data: [
      {
        eventId: anirudhEvent.id,
        eventTitle: anirudhEvent.title,
        userPgId: aarav.id,
        userName: 'Aarav Sharma',
        rating: 5,
        title: 'Unmatched stadium energy & crisp QR entry!',
        comment: 'Scanned our QR at Gate 2 in literally 4 seconds. The sound clarity in Gold Zone was unreal.',
        tags: ['Great Sound', 'Fast Entry'],
        organizerReply: 'Thank you Aarav! See you at the December encore show!',
        organizerReplyAt: new Date(),
      },
      {
        eventId: alexEvent.id,
        eventTitle: alexEvent.title,
        userPgId: karthik.id,
        userName: 'Karthik Subramanian',
        rating: 5,
        title: 'Laugh-out-loud evening with family',
        comment: 'Music Academy acoustics and Alexander Babu blending Carnatic melodies with comedy was pure gold.',
        tags: ['Family Friendly', 'Great Venue'],
      },
    ],
  });

  // Notifications in PostgreSQL
  await prisma.notification.createMany({
    data: [
      {
        userPgId: aarav.id,
        roleScope: 'USER',
        type: 'BOOKING',
        title: `Booking Confirmed: Anirudh Live (${booking1.bookingCode})`,
        message: '2 Gold Zone seats (B3, B4) confirmed for Sun, 20 Dec. Your offline QR pass is ready.',
        actionLabel: 'View QR Ticket',
        link: `/ticket/${booking1.bookingCode}`,
        read: false,
      },
      {
        userPgId: aarav.id,
        roleScope: 'USER',
        type: 'PRICE_DROP',
        title: 'Early Bird Alert: IPL Fan Screening',
        message: 'Fan Stand Passes in Chennai now start at ₹499 with ₹200 F&B voucher included.',
        actionLabel: 'Explore Event',
        link: `/events/${moreEvents[1].slug}`,
        read: false,
      },
      {
        userPgId: aarav.id,
        roleScope: 'USER',
        type: 'REFUND',
        title: 'Ghuru Coins Credited: +120 Coins',
        message: `Earned on booking ${booking2.bookingCode}. Redeem on your next checkout!`,
        actionLabel: 'View Profile',
        link: '/profile',
        read: true,
      },
    ],
  });

  // Moderation reports in PostgreSQL
  const flaggedRev = await prisma.review.create({
    data: {
      eventId: anirudhEvent.id,
      eventTitle: anirudhEvent.title,
      userPgId: karthik.id,
      userName: 'Karthik Subramanian',
      rating: 4,
      title: 'DM for spare VIP pass',
      comment: 'Great vibe! Message t.me/resale_passes if anyone needs extra VIP tickets.',
      moderationStatus: 'FLAGGED',
      autoFlagReasons: ['Contains external link / resale solicitation'],
      organizerReply: 'Please only purchase verified passes on Event Ghuru.',
      organizerReplyAt: new Date(),
    },
  });

  await prisma.moderationReport.createMany({
    data: [
      {
        targetType: 'EVENT',
        targetId: moreEvents[4].id,
        targetTitle: 'Bandra Sunset Indie Acoustic Night',
        targetOwnerId: pulseUser.id,
        organizerName: 'Pulse Collective Pvt Ltd',
        city: 'Mumbai',
        category: 'Concerts',
        reason: 'Unverified organizer badge display check & sound permit check',
        details: 'Automated trust check flagged unverified KYC organizer hosting >200 capacity event.',
        reporterName: 'Trust & Safety Engine',
        severity: 'HIGH',
        status: 'OPEN',
      },
      {
        targetType: 'REVIEW',
        targetId: flaggedRev.id,
        targetTitle: 'Promotional link in comment section',
        targetOwnerId: karthik.id,
        organizerName: 'Noise & Grains Live',
        city: 'Chennai',
        category: 'Concerts',
        reason: 'Contains external ticket resale Telegram link',
        details: 'Flagged by keyword filter for scalping solicitation.',
        reporterPgId: 'SYSTEM_AUTOMOD',
        reporterName: 'Auto-Moderation',
        severity: 'MEDIUM',
        status: 'OPEN',
      },
      {
        targetType: 'IMAGE',
        targetId: moreEvents[4].id,
        targetTitle: 'Poster artwork watermark / copyright check',
        targetOwnerId: pulseUser.id,
        organizerName: 'Pulse Collective Pvt Ltd',
        city: 'Mumbai',
        category: 'Concerts',
        reason: 'Poster contains unverified sponsor logos',
        details: 'Reported by community partner for trademark review.',
        reporterName: 'Aarav Sharma',
        reporterPgId: aarav.id,
        severity: 'LOW',
        status: 'OPEN',
      },
    ],
  });

  console.log('Seed complete! Accounts created for Customer, Organizer, and Super Admin.');
  process.exit(0);
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
