import mongoose, { Schema } from 'mongoose';

export interface IScheduledReport {
  name: string;
  reportType: string;
  format: 'csv' | 'xlsx' | 'pdf';
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY';
  hourIst: number;
  recipients: string[];
  filters: Record<string, unknown>;
  columns: string[];
  enabled: boolean;
  lastRunAt?: Date;
  lastStatus: 'NEVER' | 'SUCCESS' | 'FAILED';
  lastError?: string;
  lastTotalsJson?: Record<string, unknown>;
  nextRunAt: Date;
  createdById: string;
  createdByEmail: string;
  createdAt: Date;
  updatedAt: Date;
}

const ScheduledReportSchema = new Schema<IScheduledReport>(
  {
    name: { type: String, required: true },
    reportType: { type: String, required: true },
    format: { type: String, enum: ['csv', 'xlsx', 'pdf'], default: 'csv' },
    frequency: { type: String, enum: ['DAILY', 'WEEKLY', 'MONTHLY'], required: true },
    hourIst: { type: Number, default: 8, min: 0, max: 23 },
    recipients: { type: [String], required: true },
    filters: { type: Schema.Types.Mixed, default: {} },
    columns: { type: [String], default: [] },
    enabled: { type: Boolean, default: true, index: true },
    lastRunAt: { type: Date },
    lastStatus: {
      type: String,
      enum: ['NEVER', 'SUCCESS', 'FAILED'],
      default: 'NEVER',
    },
    lastError: { type: String },
    lastTotalsJson: { type: Schema.Types.Mixed },
    nextRunAt: { type: Date, required: true, index: true },
    createdById: { type: String, required: true },
    createdByEmail: { type: String, required: true },
  },
  { timestamps: true }
);

export const ScheduledReportModel =
  (mongoose.models.ScheduledReport as mongoose.Model<IScheduledReport> | undefined) ||
  mongoose.model<IScheduledReport>('ScheduledReport', ScheduledReportSchema);
