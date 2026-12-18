import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const TicketTierSchema = new Schema(
  {
    tierId: { type: String, required: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    priceInr: { type: Number, required: true },
    originalPriceInr: { type: Number },
    capacity: { type: Number, required: true },
    sold: { type: Number, default: 0 },
    perks: { type: [String], default: [] },
    saleWindowStart: { type: Date },
    saleWindowEnd: { type: Date },
    status: {
      type: String,
      enum: ['AVAILABLE', 'FAST_FILLING', 'SOLD_OUT'],
      default: 'AVAILABLE',
    },
  },
  { _id: false }
);

const SessionSchema = new Schema(
  {
    sessionId: { type: String, required: true },
    label: { type: String, required: true },
    dateLabel: { type: String, required: true },
    timeLabel: { type: String, required: true },
    hasSeatMap: { type: Boolean, default: true },
    seatsAvailable: { type: Number, default: 120 },
  },
  { _id: false }
);

const AddOnSchema = new Schema(
  {
    addOnId: { type: String, required: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    priceInr: { type: Number, required: true },
  },
  { _id: false }
);

const EventSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    subtitle: { type: String, default: '' },
    category: { type: String, required: true, index: true },
    moodTags: { type: [String], default: [] },
    city: { type: String, required: true, index: true },
    neighborhood: { type: String, default: '' },
    venueName: { type: String, required: true },
    address: { type: String, default: '' },
    distanceKm: { type: Number, default: 2.5 },
    lat: { type: Number, default: 13.0358 },
    lng: { type: Number, default: 80.2442 },
    coverImage: { type: String, required: true },
    galleryImages: { type: [String], default: [] },
    dateBadge: { type: String, required: true },
    dateDisplay: { type: String, required: true },
    startAt: { type: Date, index: true },
    endAt: { type: Date, index: true },
    timeBucket: {
      type: String,
      enum: ['TONIGHT', 'TOMORROW', 'THIS_WEEKEND', 'THIS_MONTH'],
      default: 'THIS_WEEKEND',
    },
    availabilityStatus: {
      type: String,
      enum: ['AVAILABLE', 'FAST_FILLING', 'ALMOST_SOLD_OUT', 'SOLD_OUT'],
      default: 'AVAILABLE',
    },
    status: {
      type: String,
      enum: [
        'DRAFT',
        'PENDING_APPROVAL',
        'CHANGES_REQUESTED',
        'SCHEDULED',
        'LIVE',
        'REJECTED',
        'FLAGGED',
        'CANCELLED',
      ],
      default: 'LIVE',
      index: true,
    },
    featured: { type: Boolean, default: false },
    trending: { type: Boolean, default: false },
    reasonTag: { type: String, default: 'Instant QR ticket' },
    minPriceInr: { type: Number, required: true },
    ratingAvg: { type: Number, default: 4.8 },
    ratingCount: { type: Number, default: 120 },
    organizerPgId: { type: String, required: true, index: true },
    organizerName: { type: String, required: true },
    organizerVerified: { type: Boolean, default: true },
    description: { type: String, required: true },
    highlights: { type: [String], default: [] },
    lineup: {
      type: [
        {
          time: String,
          title: String,
          subtitle: String,
        },
      ],
      default: [],
    },
    transitInfo: {
      metro: { type: String, default: 'Nandanam Metro (400m)' },
      parking: { type: String, default: 'Valet & Two-Wheeler Parking Available' },
      gatePolicy: { type: String, default: 'Gates open 90 mins prior • Instant QR Entry' },
    },
    sessions: { type: [SessionSchema], default: [] },
    ticketTiers: { type: [TicketTierSchema], default: [] },
    addOns: { type: [AddOnSchema], default: [] },
    refundPolicy: { type: String, default: 'Free cancellation up to 24 hrs before showtime.' },
    termsAndConditions: { type: String, default: 'Standard Event Ghuru entry & venue safety terms apply.' },
    submittedAt: { type: Date, default: Date.now, index: true },
    publishAt: { type: Date, default: null },
    reviewedBy: { type: String, default: null },
    reviewedAt: { type: Date, default: null },
    approvalNotes: { type: String, default: '' },
    requestedChangesChecklist: {
      type: [{ item: String, note: String }],
      default: [],
    },
    previousSnapshot: { type: Schema.Types.Mixed, default: null },
    internalNotes: {
      type: [{ authorName: String, note: String, createdAt: { type: Date, default: Date.now } }],
      default: [],
    },
    imageModerationStatus: {
      type: String,
      enum: ['UNCHECKED', 'PASS', 'FLAGGED'],
      default: 'UNCHECKED',
    },
  },
  { timestamps: true }
);

EventSchema.index({ status: 1, submittedAt: 1 });
EventSchema.index({ city: 1, category: 1, status: 1 });

export type EventDoc = InferSchemaType<typeof EventSchema>;
export const EventModel = mongoose.model('Event', EventSchema);
