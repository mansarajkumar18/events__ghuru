import mongoose, { Schema } from 'mongoose';

const NotificationSchema = new Schema(
  {
    userPgId: { type: String, required: true, index: true },
    roleScope: { type: String, enum: ['USER', 'ORGANIZER', 'ADMIN'], default: 'USER' },
    type: {
      type: String,
      enum: ['BOOKING', 'PRICE_DROP', 'ORGANIZER', 'REFUND', 'SYSTEM'],
      default: 'SYSTEM',
    },
    title: { type: String, required: true },
    message: { type: String, required: true },
    actionLabel: { type: String, default: 'View' },
    link: { type: String, default: '/' },
    read: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const NotificationModel = mongoose.model('Notification', NotificationSchema);
