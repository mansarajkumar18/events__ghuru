import mongoose, { Schema } from 'mongoose';

export interface IExportJob {
  jobId: string;
  reportType: string;
  format: 'csv' | 'xlsx' | 'pdf';
  filters: Record<string, unknown>;
  columns: string[];
  includePii: boolean;
  requestedById: string;
  requestedByEmail: string;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  rowCount: number;
  totalsJson: Record<string, unknown>;
  fileName: string;
  mimeType: string;
  fileBase64?: string;
  downloadToken: string;
  expiresAt: Date;
  errorMessage?: string;
  createdAt: Date;
  completedAt?: Date;
}

const ExportJobSchema = new Schema<IExportJob>(
  {
    jobId: { type: String, required: true, unique: true, index: true },
    reportType: { type: String, required: true, index: true },
    format: { type: String, enum: ['csv', 'xlsx', 'pdf'], required: true },
    filters: { type: Schema.Types.Mixed, default: {} },
    columns: { type: [String], default: [] },
    includePii: { type: Boolean, default: false },
    requestedById: { type: String, required: true, index: true },
    requestedByEmail: { type: String, required: true },
    status: {
      type: String,
      enum: ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'],
      default: 'PENDING',
      index: true,
    },
    rowCount: { type: Number, default: 0 },
    totalsJson: { type: Schema.Types.Mixed, default: {} },
    fileName: { type: String, required: true },
    mimeType: { type: String, required: true },
    fileBase64: { type: String },
    downloadToken: { type: String, required: true },
    expiresAt: { type: Date, required: true, index: true },
    errorMessage: { type: String },
    completedAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const ExportJobModel =
  (mongoose.models.ExportJob as mongoose.Model<IExportJob> | undefined) ||
  mongoose.model<IExportJob>('ExportJob', ExportJobSchema);
