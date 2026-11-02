import pino from "pino";
import { workerConfig } from "../config/env.js";

export const logger = pino({ name: "shorts-worker", level: workerConfig.logLevel });
