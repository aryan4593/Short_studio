import { isDeepStrictEqual } from "node:util";
import { prisma } from "@shorts/database";
import { VIDEO_RENDER_JOB } from "@shorts/shared/queues";
import { videoRenderOptionsSchema } from "@shorts/shared/jobs";
import { createLocalAssetStorage } from "@shorts/shared/storage";
import { env } from "../config/env.js";
import { HttpError } from "../utils/httpError.js";

function serializeVideo(video) {
  return {
    id: video.id,
    userId: video.userId ?? null,
    projectId: video.projectId,
    generatedScriptId: video.generatedScriptId ?? null,
    generationJobId: video.generationJobId ?? null,
    storageKey: video.storageKey,
    mimeType: video.mimeType ?? "video/mp4",
    sizeBytes:
      video.sizeBytes === null || video.sizeBytes === undefined ? null : Number(video.sizeBytes),
    durationMs: video.durationMs ?? null,
    width: video.width ?? null,
    height: video.height ?? null,
    frameRate: video.frameRate ?? null,
    status: video.status,
    errorMessage: video.errorMessage ?? null,
    metadata: video.metadata ?? null,
    createdAt: video.createdAt,
    updatedAt: video.updatedAt,
  };
}

function buildJobInput({ scriptId, options }) {
  return { kind: "video-render", scriptId, options };
}

function requestMatches(job, { scriptId, options }) {
  return (
    job.input?.kind === "video-render" &&
    job.input?.scriptId === scriptId &&
    isDeepStrictEqual(job.input?.options, options)
  );
}

async function enqueue(queue, job, payload) {
  const targetQueue = queue ?? (await import("./generationQueue.js")).generationQueue;
  await targetQueue.add(VIDEO_RENDER_JOB, payload, {
    jobId: job.id,
    attempts: 2,
    backoff: { type: "exponential", delay: 10_000 },
  });
}

export function createVideoService({
  database = prisma,
  queue,
  storage = createLocalAssetStorage({ rootDir: env.MEDIA_STORAGE_DIR }),
} = {}) {
  async function renderForScript(userId, scriptId, { request = {}, idempotencyKey }) {
    const options = videoRenderOptionsSchema.parse(request);
    const script = await database.generatedScript.findFirst({
      where: { id: scriptId, userId },
      include: { scenes: { orderBy: { sceneNumber: "asc" } } },
    });
    if (!script) throw new HttpError(404, "SCRIPT_NOT_FOUND", "Script not found.");
    if (script.status !== "APPROVED") {
      throw new HttpError(
        409,
        "SCRIPT_NOT_APPROVED",
        "Approve the script before rendering a video.",
      );
    }
    if (!script.scenes.length) {
      throw new HttpError(409, "SCRIPT_HAS_NO_SCENES", "This script has no scenes to render.");
    }

    const matchInput = { scriptId: script.id, options };
    const previous = await database.generationJob.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
    });
    if (previous) {
      if (!requestMatches(previous, matchInput)) {
        throw new HttpError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "This idempotency key was used for another video render request.",
        );
      }
      const existingVideo = await database.video.findFirst({
        where: { generationJobId: previous.id, userId },
      });
      return {
        job: previous,
        video: existingVideo ? serializeVideo(existingVideo) : null,
        reused: true,
      };
    }

    const activeJobs = await database.generationJob.findMany({
      where: { userId, projectId: script.projectId, status: { in: ["QUEUED", "ACTIVE"] } },
      select: { id: true, input: true, status: true, progress: true, currentStage: true },
    });
    const active = activeJobs.find((job) => requestMatches(job, matchInput));
    if (active) {
      const existingVideo = await database.video.findFirst({
        where: { generationJobId: active.id, userId },
      });
      return {
        job: active,
        video: existingVideo ? serializeVideo(existingVideo) : null,
        reused: true,
      };
    }
    if (
      activeJobs.some(
        ({ input }) =>
          input?.scriptId === scriptId &&
          ["media-prepare", "video-render", "short-generation"].includes(input.kind),
      )
    ) {
      throw new HttpError(409, "VIDEO_BUSY", "Wait for this script's current media or video job.");
    }

    let job;
    let video;
    await database.$transaction(async (transaction) => {
      job = await transaction.generationJob.create({
        data: {
          userId,
          projectId: script.projectId,
          status: "QUEUED",
          currentStage: "video-render",
          progress: 0,
          input: buildJobInput(matchInput),
          idempotencyKey,
        },
      });
      video = await transaction.video.create({
        data: {
          userId,
          projectId: script.projectId,
          generatedScriptId: script.id,
          generationJobId: job.id,
          storageKey: `${script.projectId}/${script.id}/videos/pending-${job.id}.mp4`,
          mimeType: "video/mp4",
          width: options.width,
          height: options.height,
          frameRate: options.fps,
          status: "QUEUED",
        },
      });
    });

    try {
      await enqueue(queue, job, {
        generationJobId: job.id,
        userId,
        projectId: script.projectId,
        generatedScriptId: script.id,
        videoId: video.id,
        options,
      });
    } catch {
      const message = "The video render was saved, but the background queue is unavailable.";
      await database.$transaction(async (transaction) => {
        await transaction.generationJob.update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            currentStage: "queue",
            errorCode: "QUEUE_UNAVAILABLE",
            errorMessage: message,
            finishedAt: new Date(),
          },
        });
        await transaction.video.update({
          where: { id: video.id },
          data: { status: "FAILED", errorMessage: message },
        });
      });
      throw new HttpError(
        503,
        "QUEUE_UNAVAILABLE",
        "The background queue is unavailable. Try again shortly.",
      );
    }

    return { job, video: serializeVideo(video), reused: false };
  }

  async function listForScript(userId, scriptId) {
    const script = await database.generatedScript.findFirst({
      where: { id: scriptId, userId },
      select: { id: true },
    });
    if (!script) throw new HttpError(404, "SCRIPT_NOT_FOUND", "Script not found.");

    const videos = await database.video.findMany({
      where: { userId, generatedScriptId: scriptId },
      orderBy: { createdAt: "desc" },
    });
    return { videos: videos.map(serializeVideo) };
  }

  async function getVideoContent(userId, scriptId, videoId) {
    const video = await database.video.findFirst({
      where: { id: videoId, userId, generatedScriptId: scriptId },
    });
    if (!video) throw new HttpError(404, "VIDEO_NOT_FOUND", "Rendered video not found.");
    if (video.status !== "COMPLETED") {
      throw new HttpError(409, "VIDEO_NOT_READY", "Video rendering is not completed yet.");
    }

    let buffer;
    try {
      buffer = await storage.getObject(video.storageKey);
    } catch (error) {
      if (error?.code === "ENOENT") {
        throw new HttpError(404, "VIDEO_CONTENT_NOT_FOUND", "Rendered MP4 file was not found.");
      }
      throw error;
    }

    return {
      video: serializeVideo(video),
      mimeType: video.mimeType ?? "video/mp4",
      buffer,
    };
  }

  return {
    renderForScript,
    listForScript,
    getVideoContent,
  };
}

export const videoService = createVideoService();
