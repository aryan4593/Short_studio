import { Queue } from "bullmq";
import { GENERATION_JOB_DEFAULTS, GENERATION_QUEUE_NAME } from "@shorts/shared/queues";
import { redis } from "../config/redis.js";

export const generationQueue = new Queue(GENERATION_QUEUE_NAME, {
  connection: redis,
  defaultJobOptions: GENERATION_JOB_DEFAULTS,
});
