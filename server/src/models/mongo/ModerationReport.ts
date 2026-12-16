import mongoose, { Schema } from 'mongoose';

const ModerationReportSchema = new Schema(
  {
    targetType: { type: String, enum: ['EVENT', 'REVIEW'], required: true },
    targetId: { type: String, required: true },
    targetTitle: { type: String, required: true },
    organizerName: { type: String, default: '' },
    reason: { type: String, required: true },
    details: { type: String, default: '' },
    reporterName: { type: String, default: 'Community User' },
    severity: { type: String, enum: ['HIGH', 'MEDIUM', 'LOW'], default: 'MEDIUM' },
    status: { type: String, enum: ['OPEN', 'RESOLVED', 'DISMISSED'], default: 'OPEN' },
    resolutionNote: { type: String },
  },
  { timestamps: true }
);

export const ModerationReportModel = mongoose.model('ModerationReport', ModerationReportSchema);
