import { isDeepStrictEqual } from "node:util";
import { prisma } from "@shorts/database";
import { MEDIA_PREPARE_JOB } from "@shorts/shared/queues";
import { createLocalAssetStorage } from "@shorts/shared/storage";
import { mediaPrepareRequestSchema } from "@shorts/ai-core";
import { env } from "../config/env.js";
import { HttpError } from "../utils/httpError.js";

function serializeAsset(asset) {
  return {
    id: asset.id,
    projectId: asset.projectId,
    generatedScriptId: asset.generatedScriptId ?? null,
    scriptSceneId: asset.scriptSceneId ?? null,
    generationJobId: asset.generationJobId ?? null,
    assetKey: asset.assetKey ?? null,
    type: asset.type,
    status: asset.status,
    provider: asset.provider ?? null,
    storageKey: asset.storageKey,
    mimeType: asset.mimeType ?? null,
    sizeBytes:
      asset.sizeBytes === null || asset.sizeBytes === undefined ? null : Number(asset.sizeBytes),
    metadata: asset.metadata ?? null,
    errorMessage: asset.errorMessage ?? null,
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt,
  };
}

function buildJobInput({ scriptId, targetSceneId, options }) {
  return {
    kind: "media-prepare",
    scriptId,
    targetSceneId: targetSceneId ?? null,
    options,
  };
}

function requestMatches(job, { scriptId, targetSceneId, options }) {
  return (
    job.input?.kind === "media-prepare" &&
    job.input?.scriptId === scriptId &&
    (job.input?.targetSceneId ?? null) === (targetSceneId ?? null) &&
    isDeepStrictEqual(job.input?.options, options)
  );
}

async function enqueue(queue, job, payload) {
  const targetQueue = queue ?? (await import("./generationQueue.js")).generationQueue;
  await targetQueue.add(MEDIA_PREPARE_JOB, payload, {
    jobId: job.id,
    attempts: 3,
    backoff: { type: "exponential", delay: 5_000 },
  });
}

export function createMediaService({
  database = prisma,
  queue,
  storage = createLocalAssetStorage({ rootDir: env.MEDIA_STORAGE_DIR }),
} = {}) {
  async function getApprovedScript(userId, scriptId) {
    const script = await database.generatedScript.findFirst({
      where: { id: scriptId, userId },
      include: {
        scenes: { orderBy: { sceneNumber: "asc" } },
      },
    });
    if (!script) throw new HttpError(404, "SCRIPT_NOT_FOUND", "Script not found.");
    if (script.status !== "APPROVED") {
      throw new HttpError(
        409,
        "SCRIPT_NOT_APPROVED",
        "Approve the script before preparing media assets.",
      );
    }
    return script;
  }

  async function prepareForScript(userId, scriptId, { request = {}, idempotencyKey }) {
    const parsed = mediaPrepareRequestSchema.parse(request);
    const { targetSceneId, ...options } = parsed;
    if (!options.generateImages && !options.generateAudio && !options.generateSubtitles) {
      throw new HttpError(
        400,
        "NO_MEDIA_SELECTED",
        "Select at least one media type (images, audio, or subtitles) to prepare.",
      );
    }

    const script = await getApprovedScript(userId, scriptId);
    if (!script.scenes.length) {
      throw new HttpError(409, "SCRIPT_HAS_NO_SCENES", "This script has no scenes.");
    }
    if (targetSceneId && !script.scenes.some(({ id }) => id === targetSceneId)) {
      throw new HttpError(404, "SCENE_NOT_FOUND", "Scene not found for this script.");
    }

    const matchInput = { scriptId: script.id, targetSceneId: targetSceneId ?? null, options };
    const previous = await database.generationJob.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
    });
    if (previous) {
      if (!requestMatches(previous, matchInput)) {
        throw new HttpError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "This idempotency key was used for another media preparation request.",
        );
      }
      return { job: previous, reused: true };
    }

    const activeJobs = await database.generationJob.findMany({
      where: { userId, projectId: script.projectId, status: { in: ["QUEUED", "ACTIVE"] } },
      select: { id: true, input: true, status: true, progress: true, currentStage: true },
    });
    const active = activeJobs.find((job) => requestMatches(job, matchInput));
    if (active) return { job: active, reused: true };
    if (
      activeJobs.some(
        ({ input }) =>
          input?.scriptId === scriptId &&
          ["media-prepare", "video-render", "short-generation"].includes(input.kind),
      )
    ) {
      throw new HttpError(409, "MEDIA_BUSY", "Wait for this script's current media or video job.");
    }

    const job = await database.generationJob.create({
      data: {
        userId,
        projectId: script.projectId,
        status: "QUEUED",
        currentStage: "media-prepare",
        progress: 0,
        input: buildJobInput(matchInput),
        idempotencyKey,
      },
    });

    try {
      await enqueue(queue, job, {
        generationJobId: job.id,
        userId,
        projectId: script.projectId,
        generatedScriptId: script.id,
        ...(targetSceneId ? { targetSceneId } : {}),
        options,
      });
    } catch {
      const message = "The media job was saved, but the background queue is unavailable.";
      await database.generationJob.update({
        where: { id: job.id },
        data: {
          status: "FAILED",
          currentStage: "queue",
          errorCode: "QUEUE_UNAVAILABLE",
          errorMessage: message,
          finishedAt: new Date(),
        },
      });
      throw new HttpError(
        503,
        "QUEUE_UNAVAILABLE",
        "The background queue is unavailable. Try again shortly.",
      );
    }

    return { job, reused: false };
  }

  async function listForScript(userId, scriptId) {
    const script = await database.generatedScript.findFirst({
      where: { id: scriptId, userId },
      select: { id: true, projectId: true, scenes: { select: { id: true, sceneNumber: true } } },
    });
    if (!script) throw new HttpError(404, "SCRIPT_NOT_FOUND", "Script not found.");

    const [assets, recent] = await Promise.all([
      database.generatedAsset.findMany({
        where: { userId, generatedScriptId: scriptId },
        orderBy: [{ type: "asc" }, { createdAt: "asc" }],
      }),
      database.generationJob.findMany({
        where: {
          userId,
          projectId: script.projectId,
          status: { in: ["COMPLETED", "FAILED"] },
          result: { path: ["scriptId"], equals: scriptId },
          OR: [
            { input: { path: ["kind"], equals: "short-generation" } },
            { input: { path: ["options", "generateImages"], equals: true } },
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 32,
        select: { input: true, result: true },
      }),
    ]);
    const outstanding = new Set(script.scenes.map(({ sceneNumber }) => sceneNumber));
    const missingShots = [];
    for (const { input, result } of recent) {
      const covered = script.scenes.filter(
        (scene) => !input?.targetSceneId || input.targetSceneId === scene.id,
      );
      for (const { sceneNumber } of covered) {
        if (!outstanding.delete(sceneNumber)) continue;
        missingShots.push(
          ...(result?.missingShots ?? []).filter((shot) => shot.sceneNumber === sceneNumber),
        );
      }
      if (!outstanding.size) break;
    }
    const serialized = assets.map(serializeAsset);
    return {
      assets: serialized,
      missingShots: missingShots.sort(
        (a, b) => a.sceneNumber - b.sceneNumber || a.shotIndex - b.shotIndex,
      ),
      summary: {
        total: serialized.length,
        images: serialized.filter((item) => item.type === "IMAGE").length,
        videoClips: serialized.filter((item) => item.type === "VIDEO_CLIP").length,
        audio: serialized.filter((item) => item.type === "AUDIO").length,
        subtitles: serialized.filter((item) => item.type === "SUBTITLE").length,
      },
    };
  }

  async function getAssetContent(userId, scriptId, assetId, { format = "default" } = {}) {
    const asset = await database.generatedAsset.findFirst({
      where: { id: assetId, userId, generatedScriptId: scriptId },
    });
    if (!asset) throw new HttpError(404, "ASSET_NOT_FOUND", "Media asset not found.");

    const useSrt =
      format === "srt" &&
      asset.type === "SUBTITLE" &&
      typeof asset.metadata?.srtStorageKey === "string";
    const key = useSrt ? asset.metadata.srtStorageKey : asset.storageKey;
    const mimeType = useSrt
      ? "application/x-subrip; charset=utf-8"
      : (asset.mimeType ?? "application/octet-stream");

    let buffer;
    try {
      buffer = await storage.getObject(key);
    } catch (error) {
      if (error?.code === "ENOENT") {
        throw new HttpError(404, "ASSET_CONTENT_NOT_FOUND", "Stored media file was not found.");
      }
      throw error;
    }

    return {
      asset: serializeAsset(asset),
      mimeType,
      buffer,
    };
  }

  return {
    prepareForScript,
    listForScript,
    getAssetContent,
  };
}

export const mediaService = createMediaService();
