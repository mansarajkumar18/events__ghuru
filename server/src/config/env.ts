import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

export const env = {
  port: Number(process.env.PORT || 5000),
  nodeEnv: process.env.NODE_ENV || 'development',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  jwtSecret: process.env.JWT_SECRET || 'event_ghuru_super_secret_change_in_prod',
  databaseUrl:
    process.env.DATABASE_URL ||
    'postgresql://eventghuru:eventghuru_dev@localhost:5432/event_ghuru?schema=public',
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/event_ghuru',
};
