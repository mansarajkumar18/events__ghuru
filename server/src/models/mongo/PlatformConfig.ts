import mongoose, { Schema } from 'mongoose';

const PlatformConfigSchema = new Schema(
  {
    key: { type: String, default: 'default', unique: true },
    version: { type: Number, default: 1 },
    commissionPercent: { type: Number, default: 8.0 },
    convenienceFeePercent: { type: Number, default: 6.5 },
    gstPercent: { type: Number, default: 18.0 },
    highValueRefundThresholdInr: { type: Number, default: 5000 },
    pricingEffectiveFrom: { type: Date, default: Date.now },
    payoutPolicy: {
      type: {
        settlementBufferDaysAfterEvent: { type: Number, default: 2 },
        minimumPayoutThresholdInr: { type: Number, default: 500 },
        tdsPercent: { type: Number, default: 1.0 },
        gstOnCommissionPercent: { type: Number, default: 18.0 },
      },
      default: () => ({
        settlementBufferDaysAfterEvent: 2,
        minimumPayoutThresholdInr: 500,
        tdsPercent: 1.0,
        gstOnCommissionPercent: 18.0,
      }),
    },
    categoryCommissions: {
      type: [
        {
          category: String,
          commissionPercent: Number,
        },
      ],
      default: [],
    },
    activeCities: {
      type: [
        {
          name: String,
          slug: String,
          image: String,
          displayOrder: { type: Number, default: 0 },
          launchState: {
            type: String,
            enum: ['LIVE', 'COMING_SOON', 'HIDDEN'],
            default: 'LIVE',
          },
          eventCount: Number,
          active: Boolean,
        },
      ],
      default: [],
    },
    activeCategories: {
      type: [
        {
          name: String,
          slug: String,
          icon: String,
          image: String,
          displayOrder: { type: Number, default: 0 },
          launchState: {
            type: String,
            enum: ['LIVE', 'COMING_SOON', 'HIDDEN'],
            default: 'LIVE',
          },
          count: Number,
          active: Boolean,
        },
      ],
      default: [],
    },
    featuredBannerSlots: {
      type: [
        {
          slot: String,
          title: String,
          eventTitle: String,
          eventId: String,
          targetType: { type: String, enum: ['EVENT', 'CATEGORY', 'SEARCH'], default: 'EVENT' },
          targetValue: String,
          imageUrl: String,
          city: String,
          category: String,
          audience: { type: String, enum: ['ALL', 'NEW', 'RETURNING'], default: 'ALL' },
          startAt: Date,
          endAt: Date,
          displayOrder: { type: Number, default: 0 },
          active: Boolean,
        },
      ],
      default: [],
    },
    notificationTemplates: {
      type: [
        {
          key: String,
          name: String,
          channel: { type: String, enum: ['EMAIL', 'SMS', 'WHATSAPP', 'PUSH'], default: 'EMAIL' },
          subject: String,
          body: String,
          variables: { type: [String], default: [] },
          active: { type: Boolean, default: true },
        },
      ],
      default: [],
    },
    cmsPages: {
      type: [
        {
          slug: String,
          title: String,
          body: String,
          updatedAt: Date,
        },
      ],
      default: [],
    },
    announcementBar: {
      type: {
        active: { type: Boolean, default: false },
        text: { type: String, default: '' },
        linkLabel: { type: String, default: '' },
        linkUrl: { type: String, default: '' },
        startAt: Date,
        endAt: Date,
      },
      default: () => ({ active: false, text: '', linkLabel: '', linkUrl: '' }),
    },
    featureFlags: {
      type: {
        verifiedReviewsOnly: { type: Boolean, default: true },
        allowWalletRefunds: { type: Boolean, default: true },
        autoModerationFilter: { type: Boolean, default: true },
        strictKycPaidEvents: { type: Boolean, default: true },
        bannerAttributionTracking: { type: Boolean, default: true },
      },
      default: () => ({
        verifiedReviewsOnly: true,
        allowWalletRefunds: true,
        autoModerationFilter: true,
        strictKycPaidEvents: true,
        bannerAttributionTracking: true,
      }),
    },
    maintenanceMode: {
      type: {
        enabled: { type: Boolean, default: false },
        message: {
          type: String,
          default: 'Event Ghuru is undergoing scheduled maintenance. Please check back shortly.',
        },
        allowAdminBypass: { type: Boolean, default: true },
      },
      default: () => ({
        enabled: false,
        message: 'Event Ghuru is undergoing scheduled maintenance. Please check back shortly.',
        allowAdminBypass: true,
      }),
    },
    securityConfig: {
      type: {
        ipAllowlistEnabled: { type: Boolean, default: false },
        superAdminIpAllowlist: { type: [String], default: [] },
        adminSessionTimeoutHours: { type: Number, default: 12 },
        alertThresholds: {
          type: {
            paymentFailRateWarnPct: { type: Number, default: 15 },
            paymentFailRateCritPct: { type: Number, default: 30 },
            refundSpikeWarnPct: { type: Number, default: 10 },
            webhookSilentHours: { type: Number, default: 24 },
          },
          default: () => ({
            paymentFailRateWarnPct: 15,
            paymentFailRateCritPct: 30,
            refundSpikeWarnPct: 10,
            webhookSilentHours: 24,
          }),
        },
      },
      default: () => ({
        ipAllowlistEnabled: false,
        superAdminIpAllowlist: [],
        adminSessionTimeoutHours: 12,
        alertThresholds: {
          paymentFailRateWarnPct: 15,
          paymentFailRateCritPct: 30,
          refundSpikeWarnPct: 10,
          webhookSilentHours: 24,
        },
      }),
    },
    adminRoles: {
      type: [
        {
          role: String,
          members: Number,
          permissions: [String],
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

export const PlatformConfigModel = mongoose.model('PlatformConfig', PlatformConfigSchema);
