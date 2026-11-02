import { Worker } from "bullmq";
import { prisma } from "@shorts/database";
import { connection } from "./config/redis.js";
import { workerConfig } from "./config/env.js";
import { GENERATION_QUEUE_NAME } from "./queues/names.js";
import { generationProcessor } from "./processors/generationProcessor.js";
import { UnrecoverableError } from "bullmq";
import { logger } from "./services/logger.js";

const worker = new Worker(GENERATION_QUEUE_NAME, generationProcessor, {
  connection,
  concurrency: workerConfig.concurrency,
});

worker.on("ready", () => logger.info("Generation worker connected and waiting for jobs"));
worker.on("completed", (job) => logger.info({ jobId: job.id }, "Job completed"));
worker.on("failed", (job, error) => {
  logger.error({ jobId: job?.id, err: error }, "Job failed");
  if (!job?.id) return;

  const isFinalAttempt =
    error instanceof UnrecoverableError || job.attemptsMade >= (job.opts.attempts ?? 1);
  const stage = job.name === "scripts.generate" ? "script-generation" : "infrastructure-check";
  void prisma.generationJob
    .updateMany({
      where: { id: job.id, status: { not: "FAILED" } },
      data: {
        status: isFinalAttempt ? "FAILED" : "QUEUED",
        currentStage: isFinalAttempt ? "failed" : stage,
        errorCode: isFinalAttempt ? "WORKER_FAILED" : "WORKER_RETRYING",
        errorMessage: isFinalAttempt
          ? "Background processing failed after all retry attempts. Check worker logs."
          : "A worker attempt failed; BullMQ will retry the job.",
        finishedAt: isFinalAttempt ? new Date() : null,
      },
    })
    .catch((persistenceError) => {
      logger.error({ jobId: job.id, err: persistenceError }, "Could not persist job failure state");
    });
});
worker.on("error", (error) => logger.error({ err: error }, "Worker error"));

async function shutdown(signal) {
  logger.info({ signal }, "Shutting down worker");
  await Promise.allSettled([worker.close(), connection.quit(), prisma.$disconnect()]);
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
