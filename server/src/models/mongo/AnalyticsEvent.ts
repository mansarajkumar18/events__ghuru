import mongoose, { Schema } from 'mongoose';

export type FunnelStage =
  | 'EVENT_VIEW'
  | 'EVENT_DETAIL'
  | 'CHECKOUT_STARTED'
  | 'PAYMENT_ATTEMPTED'
  | 'PAYMENT_SUCCESSFUL'
  | 'CHECKED_IN'
  | 'SEARCH_ZERO_RESULTS'
  | 'BANNER_CLICK';

const AnalyticsEventSchema = new Schema(
  {
    stage: {
      type: String,
      enum: [
        'EVENT_VIEW',
        'EVENT_DETAIL',
        'CHECKOUT_STARTED',
        'PAYMENT_ATTEMPTED',
        'PAYMENT_SUCCESSFUL',
        'CHECKED_IN',
        'SEARCH_ZERO_RESULTS',
        'BANNER_CLICK',
      ],
      required: true,
      index: true,
    },
    eventId: { type: String, index: true },
    organizerPgId: { type: String, index: true },
    city: { type: String, index: true },
    category: { type: String, index: true },
    device: { type: String, enum: ['MOBILE', 'DESKTOP', 'TABLET'], default: 'DESKTOP', index: true },
    utmSource: { type: String, default: 'direct', index: true },
    utmCampaign: { type: String, default: null },
    bannerSlot: { type: String, default: null },
    searchQuery: { type: String, default: null },
    isReturning: { type: Boolean, default: false },
    sessionId: { type: String },
    userPgId: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

AnalyticsEventSchema.index({ stage: 1, createdAt: -1 });
AnalyticsEventSchema.index({ stage: 1, category: 1, createdAt: -1 });
AnalyticsEventSchema.index({ createdAt: -1 });

export const AnalyticsEventModel = mongoose.model('AnalyticsEvent', AnalyticsEventSchema);
