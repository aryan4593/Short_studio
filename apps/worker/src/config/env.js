import { resolve } from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ path: resolve(process.cwd(), "../../.env") });

export const workerConfig = z.object({
  redisUrl: z.string().url().default("redis://localhost:6379"),
  logLevel: z.string().default("info"),
  concurrency: z.coerce.number().int().min(1).max(32).default(2),
}).parse({
  redisUrl: process.env.REDIS_URL,
  logLevel: process.env.LOG_LEVEL,
  concurrency: process.env.WORKER_CONCURRENCY,
});
