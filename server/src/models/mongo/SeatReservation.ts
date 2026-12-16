import mongoose, { Schema } from 'mongoose';

const SeatReservationSchema = new Schema(
  {
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    sessionId: { type: String, required: true, index: true },
    seatId: { type: String, required: true },
    section: { type: String, required: true },
    tierId: { type: String, required: true },
    row: { type: String, required: true },
    number: { type: Number, required: true },
    priceInr: { type: Number, required: true },
    status: {
      type: String,
      enum: ['AVAILABLE', 'HELD', 'BOOKED'],
      default: 'AVAILABLE',
    },
    bookingPgId: { type: String },
    heldBySession: { type: String },
    heldUntil: { type: Date },
  },
  { timestamps: true }
);

SeatReservationSchema.index({ eventId: 1, sessionId: 1, seatId: 1 }, { unique: true });

export const SeatReservationModel = mongoose.model('SeatReservation', SeatReservationSchema);
