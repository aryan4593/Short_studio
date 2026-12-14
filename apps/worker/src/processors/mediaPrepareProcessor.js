import { createHash } from "node:crypto";
import { UnrecoverableError } from "bullmq";
import {
  formatSrt,
  formatVtt,
  generateSceneSubtitleCues,
  resolveCompositionAssets,
} from "@shorts/ai-core";
import { mediaPrepareJobPayloadSchema } from "@shorts/shared/jobs";
import { prisma } from "@shorts/database";
import { workerConfig } from "../config/env.js";
import {
  createConfiguredAssetStorage,
  createConfiguredMediaProvider,
  createConfiguredTTSProvider,
} from "../services/mediaProviders.js";
import { logger } from "../services/logger.js";

function hashText(text) {
  return createHash("sha256")
    .update(String(text ?? ""))
    .digest("hex")
    .slice(0, 16);
}

/** Creates the persistent, injectable BullMQ processor for Phase 3B media, TTS, and subtitles. */
export function createMediaPrepareProcessor({
  database = prisma,
  mediaProviderFactory = createConfiguredMediaProvider,
  ttsProviderFactory = createConfiguredTTSProvider,
  storageFactory = createConfiguredAssetStorage,
  wordsPerMinute = workerConfig.scriptWordsPerMinute,
  log = logger,
} = {}) {
  return async function processMediaPrepare(job) {
    const payload = mediaPrepareJobPayloadSchema.parse(job.data);
    const storedJob = await database.generationJob.findFirst({
      where: { id: payload.generationJobId, userId: payload.userId, projectId: payload.projectId },
    });
    if (!storedJob) throw new Error("Media preparation job record does not exist.");

    const script = await database.generatedScript.findFirst({
      where: {
        id: payload.generatedScriptId,
        userId: payload.userId,
        projectId: payload.projectId,
        status: "APPROVED",
      },
      include: {
        scenes: { orderBy: { sceneNumber: "asc" } },
        visualCompositions: true,
      },
    });
    if (!script) {
      throw new UnrecoverableError(
        "Approved script could not be found for this media preparation job.",
      );
    }

    const targetScenes = payload.targetSceneId
      ? script.scenes.filter(({ id }) => id === payload.targetSceneId)
      : script.scenes;
    if (targetScenes.length !== (payload.targetSceneId ? 1 : script.scenes.length)) {
      throw new UnrecoverableError("Requested scene does not belong to the approved script.");
    }
    if (!targetScenes.length) {
      throw new UnrecoverableError("Approved script has no scenes to prepare media for.");
    }

    await database.generationJob.update({
      where: { id: storedJob.id },
      data: {
        status: "ACTIVE",
        currentStage: "media-prepare",
        progress: 10,
        attempts: { increment: 1 },
        startedAt: storedJob.startedAt ?? new Date(),
        finishedAt: null,
        errorCode: null,
        errorMessage: null,
      },
    });
    await job.updateProgress(10);

    const storage = storageFactory();
    const options = payload.options;
    const compositionByScene = new Map(
      script.visualCompositions.map((record) => [record.scriptSceneId, record]),
    );
    const createdAssetIds = [];
    let imageCount = 0;
    let audioCount = 0;
    let subtitleAssetId = null;

    try {
      if (options.generateImages) {
        const mediaProvider = mediaProviderFactory();
        for (const scene of targetScenes) {
          const visualRecord = compositionByScene.get(scene.id);
          if (!visualRecord?.composition || visualRecord.status !== "READY") continue;

          const result = await resolveCompositionAssets({
            composition: visualRecord.composition,
            mediaProvider,
            storage,
            projectId: script.projectId,
            scriptId: script.id,
            sceneId: scene.id,
            force: options.force,
            persistAsset: async (descriptor) => {
              const saved = await database.generatedAsset.upsert({
                where: {
                  generatedScriptId_assetKey: {
                    generatedScriptId: script.id,
                    assetKey: descriptor.assetKey,
                  },
                },
                create: {
                  userId: payload.userId,
                  projectId: script.projectId,
                  generatedScriptId: script.id,
                  scriptSceneId: scene.id,
                  generationJobId: storedJob.id,
                  assetKey: descriptor.assetKey,
                  type: "IMAGE",
                  status: "READY",
                  provider: descriptor.provider,
                  storageKey: descriptor.storageKey,
                  mimeType: descriptor.mimeType,
                  sizeBytes: BigInt(descriptor.sizeBytes),
                  metadata: {
                    ...descriptor.metadata,
                    providerAssetId: descriptor.providerAssetId,
                    sceneNumber: scene.sceneNumber,
                  },
                  errorMessage: null,
                },
                update: {
                  generationJobId: storedJob.id,
                  status: "READY",
                  provider: descriptor.provider,
                  storageKey: descriptor.storageKey,
                  mimeType: descriptor.mimeType,
                  sizeBytes: BigInt(descriptor.sizeBytes),
                  metadata: {
                    ...descriptor.metadata,
                    providerAssetId: descriptor.providerAssetId,
                    sceneNumber: scene.sceneNumber,
                  },
                  errorMessage: null,
                },
              });
              createdAssetIds.push(saved.id);
              imageCount += 1;
              return saved;
            },
          });

          if (result.resolvedAssets.length > 0) {
            await database.visualComposition.update({
              where: { id: visualRecord.id },
              data: { composition: result.composition },
            });
          }
        }
      }

      await job.updateProgress(40);
      await database.generationJob.update({
        where: { id: storedJob.id },
        data: { currentStage: "tts-audio", progress: 40 },
      });

      const existingAudio = await database.generatedAsset.findMany({
        where: {
          userId: payload.userId,
          generatedScriptId: script.id,
          type: "AUDIO",
        },
      });
      const existingAudioByScene = new Map(
        existingAudio.map((asset) => [asset.scriptSceneId, asset]),
      );

      if (options.generateAudio) {
        const ttsProvider = ttsProviderFactory();
        for (const scene of targetScenes) {
          const narrationHash = hashText(`${options.voice ?? ""}:${scene.narration}`);
          const existing = existingAudioByScene.get(scene.id);
          if (
            !options.force &&
            existing?.status === "READY" &&
            existing.metadata?.narrationHash === narrationHash
          ) {
            createdAssetIds.push(existing.id);
            audioCount += 1;
            continue;
          }

          const synthesized = await ttsProvider.synthesize({
            text: scene.narration,
            voice: options.voice,
            language: script.language,
            targetDurationSec: scene.duration,
            wordsPerMinute,
          });
          const storageKey = `${script.projectId}/${script.id}/audio/scene-${scene.sceneNumber}.wav`;
          const stored = await storage.putObject({
            key: storageKey,
            body: synthesized.audioBytes,
          });
          const assetKey = `audio:scene:${scene.id}`;
          const saved = await database.generatedAsset.upsert({
            where: {
              generatedScriptId_assetKey: {
                generatedScriptId: script.id,
                assetKey,
              },
            },
            create: {
              userId: payload.userId,
              projectId: script.projectId,
              generatedScriptId: script.id,
              scriptSceneId: scene.id,
              generationJobId: storedJob.id,
              assetKey,
              type: "AUDIO",
              status: "READY",
              provider: synthesized.provider,
              storageKey: stored.storageKey,
              mimeType: synthesized.mimeType,
              sizeBytes: BigInt(stored.sizeBytes),
              metadata: {
                ...(synthesized.metadata ?? {}),
                sceneId: scene.id,
                sceneNumber: scene.sceneNumber,
                durationMs: synthesized.durationMs,
                sampleRate: synthesized.sampleRate,
                voice: synthesized.voice,
                narrationHash,
                isMock: Boolean(synthesized.isMock),
              },
              errorMessage: null,
            },
            update: {
              generationJobId: storedJob.id,
              status: "READY",
              provider: synthesized.provider,
              storageKey: stored.storageKey,
              mimeType: synthesized.mimeType,
              sizeBytes: BigInt(stored.sizeBytes),
              metadata: {
                ...(synthesized.metadata ?? {}),
                sceneId: scene.id,
                sceneNumber: scene.sceneNumber,
                durationMs: synthesized.durationMs,
                sampleRate: synthesized.sampleRate,
                voice: synthesized.voice,
                narrationHash,
                isMock: Boolean(synthesized.isMock),
              },
              errorMessage: null,
            },
          });
          existingAudioByScene.set(scene.id, saved);
          createdAssetIds.push(saved.id);
          audioCount += 1;
        }
      }

      await job.updateProgress(75);
      await database.generationJob.update({
        where: { id: storedJob.id },
        data: { currentStage: "subtitles", progress: 75 },
      });

      if (options.generateSubtitles) {
        const sceneDurationsMs = new Map();
        for (const scene of script.scenes) {
          const audioAsset = existingAudioByScene.get(scene.id);
          const durationMs = audioAsset?.metadata?.durationMs;
          if (Number.isFinite(durationMs) && durationMs > 0) {
            sceneDurationsMs.set(scene.id, durationMs);
          }
        }

        const track = generateSceneSubtitleCues({
          scenes: script.scenes,
          sceneDurationsMs,
        });
        const vttText = formatVtt(track.cues);
        const srtText = formatSrt(track.cues);
        const vttStored = await storage.putObject({
          key: `${script.projectId}/${script.id}/subtitles/subtitles.vtt`,
          body: vttText,
        });
        const srtStored = await storage.putObject({
          key: `${script.projectId}/${script.id}/subtitles/subtitles.srt`,
          body: srtText,
        });

        const assetKey = `subtitle:script:${script.id}`;
        const savedSubtitle = await database.generatedAsset.upsert({
          where: {
            generatedScriptId_assetKey: {
              generatedScriptId: script.id,
              assetKey,
            },
          },
          create: {
            userId: payload.userId,
            projectId: script.projectId,
            generatedScriptId: script.id,
            generationJobId: storedJob.id,
            assetKey,
            type: "SUBTITLE",
            status: "READY",
            provider: "deterministic-aligner",
            storageKey: vttStored.storageKey,
            mimeType: "text/vtt; charset=utf-8",
            sizeBytes: BigInt(vttStored.sizeBytes),
            metadata: {
              totalDurationMs: track.totalDurationMs,
              cueCount: track.cueCount,
              cues: track.cues,
              srtStorageKey: srtStored.storageKey,
              srtSizeBytes: srtStored.sizeBytes,
            },
            errorMessage: null,
          },
          update: {
            generationJobId: storedJob.id,
            status: "READY",
            provider: "deterministic-aligner",
            storageKey: vttStored.storageKey,
            mimeType: "text/vtt; charset=utf-8",
            sizeBytes: BigInt(vttStored.sizeBytes),
            metadata: {
              totalDurationMs: track.totalDurationMs,
              cueCount: track.cueCount,
              cues: track.cues,
              srtStorageKey: srtStored.storageKey,
              srtSizeBytes: srtStored.sizeBytes,
            },
            errorMessage: null,
          },
        });
        subtitleAssetId = savedSubtitle.id;
        createdAssetIds.push(savedSubtitle.id);
      }

      const result = {
        kind: "media-prepare",
        scriptId: script.id,
        assetIds: createdAssetIds,
        imageCount,
        audioCount,
        subtitleAssetId,
      };
      await database.generationJob.update({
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
      await job.updateProgress(100);
      log.info(
        {
          generationJobId: storedJob.id,
          scriptId: script.id,
          imageCount,
          audioCount,
          subtitleAssetId,
        },
        "Media preparation completed",
      );
      return result;
    } catch (error) {
      await database.generationJob.update({
        where: { id: storedJob.id },
        data: {
          status: "FAILED",
          currentStage: "media-prepare",
          errorCode: error?.code ?? "MEDIA_PREPARE_FAILED",
          errorMessage: String(error?.message ?? "Media preparation failed.").slice(0, 1_000),
          finishedAt: new Date(),
        },
      });
      throw error;
    }
  };
}

export const mediaPrepareProcessor = createMediaPrepareProcessor();
