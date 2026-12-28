import { UnrecoverableError } from "bullmq";
import { prisma } from "@shorts/database";
import {
  mediaPrepareOptionsSchema,
  shortGenerationJobPayloadSchema,
  videoRenderOptionsSchema,
} from "@shorts/shared/jobs";
import { scriptGenerationProcessor } from "./scriptGenerationProcessor.js";
import { mediaPrepareProcessor } from "./mediaPrepareProcessor.js";
import { videoRenderProcessor } from "./videoRenderProcessor.js";

/** The persisted reservation is the authority for the video and script IDs. A draft
 * can be previewed here without granting access to the manual approval-only APIs. */
export function createShortGenerationProcessor({
  database = prisma,
  writeScript = scriptGenerationProcessor,
  prepareMedia = mediaPrepareProcessor,
  renderVideo = videoRenderProcessor,
} = {}) {
  return async function processShort(job) {
    const data = shortGenerationJobPayloadSchema.parse(job.data);
    const { userId, projectId, generationJobId } = data;
    const owner = { userId, projectId };
    const record = await database.generationJob.findFirst({
      where: { id: generationJobId, ...owner },
      include: { videos: { where: owner, select: { id: true, generatedScriptId: true } } },
    });
    if (record?.input?.kind !== "short-generation" || record.videos.length !== 1)
      throw new UnrecoverableError("Short job not found.");
    if (record.status === "COMPLETED") return record.result;
    if (!["QUEUED", "ACTIVE"].includes(record.status))
      throw new UnrecoverableError("Short job is closed.");
    const [video] = record.videos;
    const { visualMode, captions } = record.input;
    const updateProgress = (value) => job.updateProgress(value);
    try {
      let generatedScriptId = video.generatedScriptId;
      if (!generatedScriptId) {
        const written = await writeScript({ data, updateProgress });
        generatedScriptId = written.scriptId;
        await database.video.update({
          where: { id: video.id, ...owner, generationJobId },
          data: { generatedScriptId },
        });
      }
      if (record.currentStage !== "video-render") {
        const prepared = await prepareMedia({
          data: {
            ...data,
            generatedScriptId,
            options: mediaPrepareOptionsSchema.parse({ visualMode, generateSubtitles: captions }),
          },
          updateProgress,
        });
        const missingScenes = prepared?.missingShots
          ?.filter(({ shotIndex }) => shotIndex === 0)
          .map(({ sceneNumber }) => sceneNumber);
        if (missingScenes?.length) {
          const error = new UnrecoverableError(
            `No suitable stock visual for scene ${missingScenes.join(", ")}. Review the script and refresh its visuals before rendering.`,
          );
          error.code = "VISUAL_REVIEW_REQUIRED";
          throw error;
        }
      }
      return await renderVideo({
        data: {
          ...data,
          generatedScriptId,
          videoId: video.id,
          options: videoRenderOptionsSchema.parse({
            renderMode: "cinematic",
            burnSubtitles: captions,
          }),
        },
        updateProgress,
      });
    } catch (error) {
      const errorMessage = String(error.message || "Video generation failed.").slice(0, 1000);
      await database.$transaction(async (tx) => {
        await tx.generationJob.updateMany({
          where: { id: generationJobId, ...owner, status: { in: ["QUEUED", "ACTIVE"] } },
          data: {
            status: "FAILED",
            errorCode: error.code ?? "SHORT_GENERATION_FAILED",
            errorMessage,
            finishedAt: new Date(),
          },
        });
        await tx.video.updateMany({
          where: { id: video.id, ...owner, generationJobId, status: { in: ["QUEUED", "ACTIVE"] } },
          data: { status: "FAILED", errorMessage },
        });
      });
      throw error;
    }
  };
}
export const shortGenerationProcessor = createShortGenerationProcessor();
