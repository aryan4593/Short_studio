import pino from "pino";
import { env } from "../config/env.js";

export const logger = pino({
  name: "shorts-api",
  level: env.LOG_LEVEL,
  redact: [
    "req.headers.authorization",
    "req.headers.cookie",
    "*.accessToken",
    "*.refreshToken",
    "*.secret",
  ],
});
