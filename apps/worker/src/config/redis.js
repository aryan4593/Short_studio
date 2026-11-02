import IORedis from "ioredis";
import { workerConfig } from "./env.js";

export const connection = new IORedis(workerConfig.redisUrl, {
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
});
