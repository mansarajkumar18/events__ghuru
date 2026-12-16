import mongoose, { Schema } from 'mongoose';

const PlatformConfigSchema = new Schema(
  {
    key: { type: String, default: 'default', unique: true },
    commissionPercent: { type: Number, default: 8.0 },
    convenienceFeePercent: { type: Number, default: 6.5 },
    gstPercent: { type: Number, default: 18.0 },
    activeCities: {
      type: [
        {
          name: String,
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
          icon: String,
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
          eventTitle: String,
          city: String,
          active: Boolean,
        },
      ],
      default: [],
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
