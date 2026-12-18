import mongoose from 'mongoose';
import { env } from './env.js';

let connectingPromise: Promise<typeof mongoose> | null = null;

export async function connectMongo() {
  if (mongoose.connection.readyState === 1) return;
  if (!connectingPromise) {
    connectingPromise = mongoose
      .connect(env.mongoUri, {
        serverSelectionTimeoutMS: 3500,
        connectTimeoutMS: 3500,
      })
      .finally(() => {
        connectingPromise = null;
      });
  }
  await connectingPromise;
}
