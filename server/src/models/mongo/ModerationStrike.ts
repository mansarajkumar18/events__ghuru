import mongoose, { Schema } from 'mongoose';

const ModerationStrikeSchema = new Schema(
  {
    subjectType: { type: String, enum: ['ORGANIZER', 'USER'], required: true, index: true },
    subjectId: { type: String, required: true, index: true },
    subjectName: { type: String, required: true },
    reportId: { type: String, default: null },
    severity: {
      type: String,
      enum: ['WARNING', 'STRIKE_1', 'STRIKE_2', 'STRIKE_3_SUSPENSION'],
      required: true,
    },
    reason: { type: String, required: true },
    issuedByAdminId: { type: String, default: null },
    issuedByName: { type: String, required: true },
    appealStatus: {
      type: String,
      enum: ['NONE', 'PENDING', 'APPROVED_RESTORED', 'REJECTED'],
      default: 'NONE',
    },
    appealReason: { type: String },
    appealedAt: { type: Date },
    appealReviewedBy: { type: String },
    appealReviewedAt: { type: Date },
    appealDecisionNote: { type: String },
  },
  { timestamps: true }
);

export const ModerationStrikeModel = mongoose.model('ModerationStrike', ModerationStrikeSchema);
