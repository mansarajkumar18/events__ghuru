import mongoose, { Schema } from 'mongoose';

export interface ISavedView {
  module: string;
  name: string;
  filters: Record<string, string>;
  columns: string[];
  isShared: boolean;
  createdById: string;
  createdByEmail: string;
  createdAt: Date;
}

const SavedViewSchema = new Schema<ISavedView>(
  {
    module: { type: String, required: true, index: true },
    name: { type: String, required: true },
    filters: { type: Schema.Types.Mixed, default: {} },
    columns: { type: [String], default: [] },
    isShared: { type: Boolean, default: false },
    createdById: { type: String, required: true, index: true },
    createdByEmail: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const SavedViewModel =
  (mongoose.models.SavedView as mongoose.Model<ISavedView> | undefined) ||
  mongoose.model<ISavedView>('SavedView', SavedViewSchema);
