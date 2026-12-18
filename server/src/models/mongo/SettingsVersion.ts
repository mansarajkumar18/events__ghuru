import mongoose, { Schema } from 'mongoose';

const SettingsVersionSchema = new Schema(
  {
    configKey: { type: String, default: 'default', index: true },
    version: { type: Number, required: true, index: true },
    snapshotJson: { type: Schema.Types.Mixed, required: true },
    changedByEmail: { type: String, required: true },
    changedByName: { type: String, required: true },
    reason: { type: String, default: '' },
    summary: { type: String, default: '' },
  },
  { timestamps: true }
);

export const SettingsVersionModel = mongoose.model('SettingsVersion', SettingsVersionSchema);
