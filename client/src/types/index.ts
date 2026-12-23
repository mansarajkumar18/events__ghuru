export type UserRole = 'USER' | 'ORGANIZER' | 'ADMIN';

export interface OrganizerProfile {
  id: string;
  userId: string;
  brandName: string;
  legalName: string;
  gstin?: string | null;
  pan?: string | null;
  bankName?: string | null;
  bankAccountLast4?: string | null;
  ifsc?: string | null;
  kycStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
  commissionRate: number;
}

export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: UserRole;
  status: 'ACTIVE' | 'SUSPENDED';
  city: string;
  interests: string[];
  savedAttendees: Array<{ name: string; email: string; phone: string }>;
  ghuruCoins: number;
  twoFactorEnabled: boolean;
  marketingOptIn?: boolean;
  adminSubRole?: string | null;
  permissions?: string[];
  organizerProfile?: OrganizerProfile | null;
}

export interface TicketTier {
  tierId: string;
  name: string;
  description: string;
  priceInr: number;
  originalPriceInr?: number;
  capacity: number;
  sold: number;
  remaining?: number;
  convenienceFeeInr?: number;
  gstInr?: number;
  allInPriceInr?: number;
  saleWindow?: string;
  perks: string[];
  status: 'AVAILABLE' | 'FAST_FILLING' | 'SOLD_OUT';
}

export interface OrganizerPublicSummary {
  userId: string;
  brandName: string;
  city: string;
  categoryFocus: string;
  kycVerified: boolean;
  gstVerified: boolean;
  bankVerified: boolean;
  followerCount: number;
  isFollowing: boolean;
  liveEventCount: number;
  pastEventCount: number;
  ratingAvg: number;
  ratingCount: number;
}

export interface EventSession {
  sessionId: string;
  label: string;
  dateLabel: string;
  timeLabel: string;
  hasSeatMap: boolean;
  seatsAvailable: number;
}

export interface EventAddOn {
  addOnId: string;
  name: string;
  description: string;
  priceInr: number;
}

export interface EventDoc {
  _id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: string;
  moodTags: string[];
  city: string;
  neighborhood: string;
  venueName: string;
  address: string;
  distanceKm?: number | null;
  lat: number;
  lng: number;
  coverImage: string;
  galleryImages: string[];
  dateBadge: string;
  dateDisplay: string;
  startAt?: string | null;
  timeBucket: string;
  availabilityStatus: 'AVAILABLE' | 'FAST_FILLING' | 'ALMOST_SOLD_OUT' | 'SOLD_OUT';
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'CHANGES_REQUESTED' | 'SCHEDULED' | 'LIVE' | 'REJECTED' | 'FLAGGED';
  isEnded?: boolean;
  isSoldOut?: boolean;
  remainingCapacity?: number;
  featured: boolean;
  trending: boolean;
  reasonTag: string;
  minPriceInr: number;
  minAllInPriceInr?: number;
  convenienceFeePercent?: number;
  gstPercent?: number;
  ratingAvg: number;
  ratingCount: number;
  organizerPgId: string;
  organizerName: string;
  organizerVerified: boolean;
  description: string;
  highlights: string[];
  lineup: Array<{ time: string; title: string; subtitle: string }>;
  transitInfo?: { metro: string; parking: string; gatePolicy: string };
  sessions: EventSession[];
  ticketTiers: TicketTier[];
  addOns: EventAddOn[];
  refundPolicy?: string;
  termsAndConditions?: string;
  approvalNotes?: string;
}

export interface SeatDoc {
  _id: string;
  seatId: string;
  section: string;
  tierId: string;
  row: string;
  number: number;
  priceInr: number;
  status: 'AVAILABLE' | 'HELD' | 'BOOKED';
}

export interface ReviewDoc {
  _id: string;
  eventId: string;
  eventTitle: string;
  userName: string;
  rating: number;
  title: string;
  comment: string;
  tags: string[];
  organizerReply?: string;
  createdAt: string;
}

export interface TicketRecord {
  id: string;
  ticketCode: string;
  qrPayload: string;
  tierName: string;
  seatLabel?: string | null;
  holderName: string;
  priceInr: number;
  status: 'VALID' | 'USED' | 'CANCELLED';
  checkedInAt?: string | null;
  gateName?: string | null;
}

export interface BookingRecord {
  id: string;
  bookingCode: string;
  eventMongoId: string;
  eventTitle: string;
  city: string;
  venueName: string;
  sessionLabel: string;
  sessionDate: string;
  status: 'CONFIRMED' | 'PENDING' | 'CANCELLED' | 'REFUNDED';
  subtotalInr: number;
  convenienceFeeInr: number;
  gstInr: number;
  discountInr: number;
  totalInr: number;
  promoCode?: string | null;
  attendeeName: string;
  attendeeEmail: string;
  attendeePhone: string;
  createdAt: string;
  tickets: TicketRecord[];
  payments: Array<{
    id: string;
    txnRef: string;
    method: string;
    provider: string;
    amountInr: number;
    status: string;
    paidAt: string;
  }>;
  refunds?: Array<{
    id: string;
    amountInr: number;
    reason: string;
    status: string;
  }>;
  event?: {
    title: string;
    coverImage: string;
    slug: string;
    startAt?: string | null;
    refundPolicy?: string | null;
  } | null;
}

export interface CoinTransactionDoc {
  id: string;
  delta: number;
  balanceAfter: number;
  reason: string;
  bookingId?: string | null;
  createdAt: string;
}
