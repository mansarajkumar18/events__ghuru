import mongoose from 'mongoose';
import { env } from './env.js';

let connectingPromise: Promise<typeof mongoose> | null = null;

export async function connectMongo() {
  if (mongoose.connection.readyState === 1) return;
  if (!connectingPromise) {
    connectingPromise = mongoose
      .connect(env.mongoUri, {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 4000,
        connectTimeoutMS: 4000,
      })
      .finally(() => {
        connectingPromise = null;
      });
  }
  await connectingPromise;
}
