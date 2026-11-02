import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";
import { redis } from "./config/redis.js";
import { prisma } from "@shorts/database";
import { generationQueue } from "./services/generationQueue.js";

const app = createApp();
const server = app.listen(env.API_PORT, () => {
  logger.info({ port: env.API_PORT, authMode: env.AUTH_MODE }, "API listening");
});

async function shutdown(signal) {
  logger.info({ signal }, "Shutting down API");
  server.close(async () => {
    await Promise.allSettled([generationQueue.close(), redis.quit(), prisma.$disconnect()]);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
