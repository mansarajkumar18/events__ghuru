import mongoose, { Schema } from 'mongoose';

const ModerationReportSchema = new Schema(
  {
    targetType: {
      type: String,
      enum: ['EVENT', 'REVIEW', 'ORGANIZER', 'USER', 'IMAGE'],
      required: true,
      index: true,
    },
    targetId: { type: String, required: true, index: true },
    targetTitle: { type: String, required: true },
    targetOwnerId: { type: String, default: null },
    organizerName: { type: String, default: '' },
    city: { type: String, default: '' },
    category: { type: String, default: '' },
    reason: { type: String, required: true },
    details: { type: String, default: '' },
    targetSnapshot: { type: Schema.Types.Mixed, default: null },
    evidenceUrls: { type: [String], default: [] },
    reporterPgId: { type: String, default: null, index: true },
    reporterName: { type: String, default: 'Community User' },
    severity: { type: String, enum: ['HIGH', 'MEDIUM', 'LOW'], default: 'MEDIUM', index: true },
    status: {
      type: String,
      enum: ['OPEN', 'ESCALATED', 'RESOLVED', 'DISMISSED', 'APPEALED'],
      default: 'OPEN',
      index: true,
    },
    actionTaken: { type: String, default: 'NONE' },
    resolutionNote: { type: String },
    resolvedByName: { type: String },
    resolvedAt: { type: Date },
    appealStatus: {
      type: String,
      enum: ['NONE', 'PENDING', 'APPROVED', 'REJECTED'],
      default: 'NONE',
    },
    appealMessage: { type: String },
    appealedAt: { type: Date },
    appealResolutionNote: { type: String },
  },
  { timestamps: true }
);

ModerationReportSchema.index({ targetType: 1, targetId: 1, status: 1 });

export const ModerationReportModel = mongoose.model('ModerationReport', ModerationReportSchema);
