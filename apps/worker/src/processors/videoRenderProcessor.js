import { UnrecoverableError } from "bullmq";
import { renderShortVideo } from "@shorts/video-engine";
import { videoRenderJobPayloadSchema } from "@shorts/shared/jobs";
import { prisma } from "@shorts/database";
import { workerConfig } from "../config/env.js";
import { createConfiguredAssetStorage } from "../services/mediaProviders.js";
import { logger } from "../services/logger.js";

/** Creates the injectable BullMQ processor for Phase 4 FFmpeg video rendering. */
export function createVideoRenderProcessor({
  database = prisma,
  storageFactory = createConfiguredAssetStorage,
  renderFn = renderShortVideo,
  ffmpegBin = workerConfig.ffmpegBinPath,
  ffprobeBin = workerConfig.ffprobeBinPath,
  log = logger,
} = {}) {
  return async function processVideoRender(job) {
    const payload = videoRenderJobPayloadSchema.parse(job.data);
    const storedJob = await database.generationJob.findFirst({
      where: { id: payload.generationJobId, userId: payload.userId, projectId: payload.projectId },
    });
    if (!storedJob) throw new Error("Video render job record does not exist.");
    const direct = storedJob.input?.kind === "short-generation";

    const existingVideo = await database.video.findFirst({
      where: {
        id: payload.videoId,
        generationJobId: storedJob.id,
        userId: payload.userId,
        projectId: payload.projectId,
        generatedScriptId: payload.generatedScriptId,
      },
    });
    if (!existingVideo) {
      throw new UnrecoverableError("Video record does not exist for this render job.");
    }
    if (existingVideo.status === "COMPLETED") {
      return { videoId: existingVideo.id, reused: true };
    }

    const script = await database.generatedScript.findFirst({
      where: {
        id: payload.generatedScriptId,
        userId: payload.userId,
        projectId: payload.projectId,
        ...(direct ? {} : { status: "APPROVED" }),
      },
      include: {
        scenes: { orderBy: { sceneNumber: "asc" } },
        visualCompositions: true,
        generatedAssets: true,
      },
    });
    if (!script) {
      throw new UnrecoverableError("Approved script could not be found for this video render job.");
    }

    await database.$transaction(async (transaction) => {
      await transaction.generationJob.update({
        where: { id: storedJob.id },
        data: {
          status: "ACTIVE",
          currentStage: "video-render",
          progress: direct ? 78 : 10,
          attempts: { increment: direct ? 0 : 1 },
          startedAt: storedJob.startedAt ?? new Date(),
          finishedAt: null,
          errorCode: null,
          errorMessage: null,
        },
      });
      await transaction.video.update({
        where: { id: existingVideo.id },
        data: { status: "ACTIVE", errorMessage: null },
      });
    });
    await job.updateProgress(direct ? 78 : 10);

    try {
      const storage = storageFactory();
      const rendered = await renderFn({
        script,
        compositions: script.visualCompositions,
        assets: script.generatedAssets,
        storage,
        videoId: existingVideo.id,
        ffmpegBin,
        ffprobeBin,
        options: payload.options,
        onProgress: async (value) => {
          const progress = direct ? 78 + Math.round(value * 0.21) : value;
          await database.generationJob.update({
            where: { id: storedJob.id },
            data: { progress },
          });
          await job.updateProgress(progress);
        },
      });

      const result = {
        kind: "video-render",
        scriptId: script.id,
        videoId: existingVideo.id,
        storageKey: rendered.storageKey,
        durationMs: rendered.probe.durationMs,
        width: rendered.probe.width,
        height: rendered.probe.height,
        ...(storedJob.result?.missingShots?.length
          ? { missingShots: storedJob.result.missingShots }
          : {}),
        ...(storedJob.result?.fallbackScenes?.length
          ? { fallbackScenes: storedJob.result.fallbackScenes }
          : {}),
      };

      await database.$transaction(async (transaction) => {
        await transaction.video.update({
          where: { id: existingVideo.id },
          data: {
            storageKey: rendered.storageKey,
            mimeType: rendered.mimeType,
            sizeBytes: BigInt(rendered.sizeBytes),
            durationMs: rendered.probe.durationMs,
            width: rendered.probe.width,
            height: rendered.probe.height,
            frameRate: rendered.probe.frameRate,
            status: "COMPLETED",
            errorMessage: null,
            metadata: {
              probe: rendered.probe,
              quality: rendered.quality,
              options: payload.options,
            },
          },
        });
        await transaction.generationJob.update({
          where: { id: storedJob.id },
          data: {
            status: "COMPLETED",
            currentStage: "completed",
            progress: 100,
            result,
            errorCode: null,
            errorMessage: null,
            finishedAt: new Date(),
          },
        });
      });

      await job.updateProgress(100);
      log.info(
        {
          generationJobId: storedJob.id,
          scriptId: script.id,
          videoId: existingVideo.id,
          durationMs: rendered.probe.durationMs,
        },
        "Video rendering completed",
      );
      return result;
    } catch (error) {
      const message = String(error?.message ?? "Video rendering failed.").slice(0, 1_000);
      await database.$transaction(async (transaction) => {
        await transaction.video.update({
          where: { id: existingVideo.id },
          data: { status: "FAILED", errorMessage: message },
        });
        await transaction.generationJob.update({
          where: { id: storedJob.id },
          data: {
            status: "FAILED",
            currentStage: "video-render",
            errorCode: error?.code ?? "VIDEO_RENDER_FAILED",
            errorMessage: message,
            finishedAt: new Date(),
          },
        });
      });
      throw error;
    }
  };
}

export const videoRenderProcessor = createVideoRenderProcessor();
