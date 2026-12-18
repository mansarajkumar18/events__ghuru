import mongoose, { Schema } from 'mongoose';

const HealthSnapshotSchema = new Schema(
  {
    overall: { type: String, enum: ['HEALTHY', 'DEGRADED'], required: true },
    services: { type: [Schema.Types.Mixed], default: [] },
    anomaliesCount: { type: Number, default: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

HealthSnapshotSchema.index({ createdAt: -1 });

export const HealthSnapshotModel = mongoose.model('HealthSnapshot', HealthSnapshotSchema);
