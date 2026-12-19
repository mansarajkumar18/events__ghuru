import mongoose from 'mongoose';
import { env } from './env.js';

mongoose.set('bufferTimeoutMS', 3500);

let connectingPromise: Promise<typeof mongoose> | null = null;

export async function connectMongo() {
  if (mongoose.connection.readyState === 1) return;
  if (!connectingPromise) {
    connectingPromise = mongoose
      .connect(env.mongoUri, {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 3500,
        connectTimeoutMS: 3500,
      })
      .finally(() => {
        connectingPromise = null;
      });
  }
  await connectingPromise;
}
