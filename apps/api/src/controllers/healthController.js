import { prisma } from "@shorts/database";
import { redis } from "../config/redis.js";

async function pingRedisWithTimeout() {
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error("Redis readiness check timed out")), 2_000);
  });
  return Promise.race([redis.ping(), timeout]).finally(() => clearTimeout(timeoutId));
}

export function getLiveness(_request, response) {
  response.json({ status: "ok", service: "shorts-api", timestamp: new Date().toISOString() });
}

export async function getReadiness(_request, response) {
  const checks = await Promise.allSettled([prisma.$queryRaw`SELECT 1`, pingRedisWithTimeout()]);
  const [database, queue] = checks.map((check) => check.status === "fulfilled");
  const ready = database && queue;

  response.status(ready ? 200 : 503).json({
    status: ready ? "ready" : "not_ready",
    checks: { database: database ? "ok" : "unavailable", redis: queue ? "ok" : "unavailable" },
    timestamp: new Date().toISOString(),
  });
}
