import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
dotenv.config({ path: path.join(repoRoot, ".env") });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.string().default("info"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().url().default("http://localhost:5173"),
  AUTH_MODE: z.enum(["development", "clerk"]).default("development"),
  CLERK_PUBLISHABLE_KEY: z.string().optional(),
  CLERK_SECRET_KEY: z.string().optional(),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().url().default("redis://localhost:6379"),
  MAX_PROJECT_PROMPT_LENGTH: z.coerce.number().int().min(100).max(10_000).default(2_000),
  SCRIPT_WORDS_PER_MINUTE: z.coerce.number().int().min(60).max(240).default(145),
  MEDIA_STORAGE_DIR: z
    .string()
    .trim()
    .min(1)
    .default("./storage/media")
    .transform((dir) => (path.isAbsolute(dir) ? dir : path.resolve(repoRoot, dir))),
});

export const env = envSchema.parse(process.env);

if (
  env.NODE_ENV === "production" &&
  (env.AUTH_MODE !== "clerk" || !env.CLERK_SECRET_KEY || !env.CLERK_PUBLISHABLE_KEY)
) {
  throw new Error("Production requires AUTH_MODE=clerk and both Clerk keys.");
}

if (env.AUTH_MODE === "clerk" && (!env.CLERK_SECRET_KEY || !env.CLERK_PUBLISHABLE_KEY)) {
  throw new Error("Clerk mode requires CLERK_SECRET_KEY and CLERK_PUBLISHABLE_KEY.");
}
