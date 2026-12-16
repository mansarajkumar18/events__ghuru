import mongoose, { Schema } from 'mongoose';

const ReviewSchema = new Schema(
  {
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    eventTitle: { type: String, required: true },
    userPgId: { type: String, required: true },
    userName: { type: String, required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, default: '' },
    comment: { type: String, required: true },
    tags: { type: [String], default: [] },
    organizerReply: { type: String },
    organizerReplyAt: { type: Date },
    moderationStatus: {
      type: String,
      enum: ['PUBLISHED', 'FLAGGED', 'REMOVED'],
      default: 'PUBLISHED',
    },
  },
  { timestamps: true }
);

export const ReviewModel = mongoose.model('Review', ReviewSchema);
