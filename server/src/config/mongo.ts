import mongoose from 'mongoose';
import { env } from './env.js';

// Never silently buffer Mongoose queries when disconnected; fail fast with exact connection state.
mongoose.set('bufferCommands', false);

interface MongoGlobalCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  lastError: string | null;
}

const globalForMongo = globalThis as unknown as {
  __eventGhuruMongo?: MongoGlobalCache;
};

const cache: MongoGlobalCache =
  globalForMongo.__eventGhuruMongo ?? {
    conn: null,
    promise: null,
    lastError: null,
  };
globalForMongo.__eventGhuruMongo = cache;

export function sanitizeMongoError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'MongoDB connection failed');
  // Redact any embedded credentials like mongodb+srv://user:pass@host
  return raw.replace(/(mongodb(?:\+srv)?:\/\/)([^:@\s]+):([^@\s]+)@/gi, '$1***:***@');
}

export function getLastMongoError(): string | null {
  return cache.lastError;
}

function resolveMongoConnectionConfig(): { uri: string; dbName?: string } {
  const rawEnv = (process.env.MONGODB_URI || '').trim().replace(/^['"]|['"]$/g, '');
  if (process.env.VERCEL === '1' && !rawEnv) {
    throw new Error(
      'MONGODB_URI environment variable is missing in Vercel Project Settings.'
    );
  }
  const uri = rawEnv || env.mongoUri;
  // If Atlas URI has no database name in the path (e.g. ...mongodb.net/?retryWrites=true), default to event_ghuru
  const pathMatch = /^mongodb(?:\+srv)?:\/\/[^/]+(?:\/([^?]*))?/i.exec(uri);
  const explicitDb = pathMatch?.[1]?.trim();
  return explicitDb ? { uri } : { uri, dbName: 'event_ghuru' };
}

export async function connectMongo(): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    cache.lastError = null;
    return mongoose;
  }

  if (!cache.promise) {
    let config: { uri: string; dbName?: string };
    try {
      config = resolveMongoConnectionConfig();
    } catch (err) {
      cache.lastError = sanitizeMongoError(err);
      console.error('[MongoDB Configuration Error]', cache.lastError);
      throw err;
    }

    cache.promise = mongoose
      .connect(config.uri, {
        ...(config.dbName ? { dbName: config.dbName } : {}),
        maxPoolSize: 10,
        minPoolSize: 0,
        serverSelectionTimeoutMS: 5000,
        connectTimeoutMS: 5000,
        socketTimeoutMS: 20000,
      })
      .then((m) => {
        cache.conn = m;
        cache.lastError = null;
        return m;
      })
      .catch((err) => {
        cache.promise = null;
        cache.conn = null;
        cache.lastError = sanitizeMongoError(err);
        console.error('[MongoDB Connection Error]', cache.lastError);
        throw err;
      });
  }

  return cache.promise;
}
