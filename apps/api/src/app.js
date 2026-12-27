import { clerkMiddleware } from "@clerk/express";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { notFound } from "./middleware/notFound.js";
import { healthRouter } from "./routes/health.js";
import { projectRouter } from "./routes/projects.js";
import { generationJobRouter } from "./routes/generationJobs.js";
import { scriptsRouter } from "./routes/scripts.js";
import { logger } from "./utils/logger.js";
import { requireUser } from "./middleware/requireUser.js";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  if (env.AUTH_MODE === "clerk") {
    app.use(
      clerkMiddleware({
        publishableKey: env.CLERK_PUBLISHABLE_KEY,
        secretKey: env.CLERK_SECRET_KEY,
        authorizedParties: [new URL(env.CORS_ORIGIN).origin],
      }),
    );
  }
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(pinoHttp({ logger }));
  app.use(
    "/api",
    rateLimit({
      windowMs: 60_000,
      limit: 120,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      handler: (_request, response) =>
        response.status(429).json({
          error: { code: "RATE_LIMITED", message: "Too many requests. Try again shortly." },
        }),
    }),
  );

  app.use("/api/health", healthRouter);
  app.use("/api/projects", requireUser, projectRouter);
  app.use("/api/generation-jobs", requireUser, generationJobRouter);
  app.use("/api/scripts", requireUser, scriptsRouter);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
