import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { scriptGenerationConfigSchema } from "@shorts/ai-core";
import { prisma } from "@shorts/database";
import { SHORT_GENERATE_JOB, SCRIPT_GENERATE_JOB } from "@shorts/shared/queues";
import { HttpError } from "../utils/httpError.js";

const settings = {
  visualMode: z.enum(["storyboard", "ai-animation", "script-driven"]).default("storyboard"),
  captions: z.boolean().default(true),
};
const creation = {
  duration: scriptGenerationConfigSchema.shape.targetDuration.default(30),
  tone: scriptGenerationConfigSchema.shape.tone.default("Educational"),
  reviewFirst: z.boolean().default(false),
  ...settings,
};
export const shortRequestSchema = z.union([
  z.strictObject({ prompt: z.string().trim().min(8).max(2000), ...creation }),
  z.strictObject({
    random: z.literal(true),
    preferences: z.string().trim().max(2000).default(""),
    ...creation,
  }),
  z.object({ scriptId: z.string().trim().min(1).max(128), ...settings }).strict(),
]);

function jobInput(options) {
  const { visualMode, captions } = options;
  if (options.scriptId)
    return { kind: "short-generation", scriptId: options.scriptId, visualMode, captions };
  const config = scriptGenerationConfigSchema.parse({
    targetDuration: options.duration,
    sceneCount: { 30: 4, 45: 6, 60: 8 }[options.duration],
    language: "English",
    category: "General",
    targetAudience: "Curious general audience",
    style: "Explainer",
    tone: options.tone,
    includeCallToAction: true,
  });
  return {
    kind: options.reviewFirst ? "script-generation" : "short-generation",
    ...(options.random
      ? { random: true, preferences: options.preferences }
      : { topic: options.prompt }),
    config,
    visualMode,
    captions,
  };
}

/** Reserve all outputs before enqueueing. Retries of a submission reuse the same BullMQ ID. */
export function createShortService({ database = prisma, queue } = {}) {
  async function generate(userId, body, idempotencyKey) {
    const options = shortRequestSchema.parse(body);
    const input = jobInput(options);
    const video = input.kind === "short-generation";
    const find = () =>
      database.generationJob.findUnique({
        where: { userId_idempotencyKey: { userId, idempotencyKey } },
      });
    let job = await find();
    let reused = Boolean(job);
    if (!job) {
      try {
        job = await database.$transaction(async (tx) => {
          let projectId;
          if (options.scriptId) {
            const script = await tx.generatedScript.findFirst({
              where: { id: options.scriptId, userId },
              select: { id: true, projectId: true },
            });
            if (!script) throw new HttpError(404, "SCRIPT_NOT_FOUND", "Script not found.");
            projectId = script.projectId;
            // Serialize competing submissions for this project before checking pending videos.
            await tx.project.update({
              where: { id: projectId, userId },
              data: { updatedAt: new Date() },
            });
            const pending = await tx.video.findFirst({
              where: {
                userId,
                projectId,
                generatedScriptId: script.id,
                status: { in: ["QUEUED", "ACTIVE"] },
              },
              select: { generationJob: true },
            });
            if (pending?.generationJob) {
              if (!isDeepStrictEqual(pending.generationJob.input, input))
                throw new HttpError(
                  409,
                  "VIDEO_BUSY",
                  "A video is already in progress for this script.",
                );
              reused = true;
              return pending.generationJob;
            }
          } else {
            await tx.user.upsert({ where: { id: userId }, update: {}, create: { id: userId } });
            const project = await tx.project.create({
              data: {
                userId,
                prompt: options.random ? options.preferences : options.prompt,
                title: options.random
                  ? "Random video"
                  : options.prompt.split(/\s+/).slice(0, 9).join(" ").slice(0, 80),
              },
            });
            projectId = project.id;
          }
          const created = await tx.generationJob.create({
            data: {
              userId,
              projectId,
              input,
              idempotencyKey,
              status: "QUEUED",
              currentStage: options.random
                ? "topic-selection"
                : options.scriptId
                  ? "media-prepare"
                  : "script-generation",
              progress: 0,
            },
          });
          if (video)
            await tx.video.create({
              data: {
                userId,
                projectId,
                generatedScriptId: options.scriptId,
                generationJobId: created.id,
                storageKey: projectId + "/videos/pending-" + created.id + ".mp4",
                mimeType: "video/mp4",
                width: 1080,
                height: 1920,
                frameRate: 30,
                status: "QUEUED",
              },
            });
          return created;
        });
      } catch (error) {
        if (error.code !== "P2002") throw error;
        job = await find();
        if (!job) throw error;
        reused = true;
      }
    }
    if (!isDeepStrictEqual(job.input, input))
      throw new HttpError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "This submission key belongs to another request.",
      );
    if (job.status === "QUEUED") {
      try {
        const target = queue ?? (await import("./generationQueue.js")).generationQueue;
        await target.add(
          video ? SHORT_GENERATE_JOB : SCRIPT_GENERATE_JOB,
          { generationJobId: job.id, userId, projectId: job.projectId },
          { jobId: job.id, attempts: 1 },
        );
      } catch {
        const errorMessage = "We couldn't start this job. Please try again.";
        await database.$transaction(async (tx) => {
          const changed = await tx.generationJob.updateMany({
            where: { id: job.id, userId, status: "QUEUED" },
            data: {
              status: "FAILED",
              currentStage: "queue",
              errorCode: "QUEUE_UNAVAILABLE",
              errorMessage,
              finishedAt: new Date(),
            },
          });
          if (changed.count && video)
            await tx.video.updateMany({
              where: { generationJobId: job.id, userId },
              data: { status: "FAILED", errorMessage },
            });
        });
        throw new HttpError(503, "QUEUE_UNAVAILABLE", errorMessage);
      }
    }
    return { job, reused };
  }
  return { generate };
}

export const shortService = createShortService();
