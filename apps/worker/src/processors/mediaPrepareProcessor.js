import { createHash } from "node:crypto";
import { UnrecoverableError } from "bullmq";
import {
  buildFallbackCanvasBody,
  collectUnresolvedAssetRefs,
  formatSrt,
  formatVtt,
  generateSceneSubtitleCues,
  planSceneCanvasAnimation,
  planShortShots,
  resolveCompositionAssets,
} from "@shorts/ai-core";
import { renderCanvasAnimationToMp4 } from "@shorts/video-engine";
import { mediaPrepareJobPayloadSchema } from "@shorts/shared/jobs";
import { prisma } from "@shorts/database";
import { workerConfig } from "../config/env.js";
import { createConfiguredLLMProvider } from "../services/llmProvider.js";
import {
  createConfiguredAssetStorage,
  createConfiguredMediaProvider,
  createConfiguredTTSProvider,
} from "../services/mediaProviders.js";
import { logger } from "../services/logger.js";

const visualMimeToExtension = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "video/mp4": "mp4",
  "video/webm": "webm",
};

function hashText(text) {
  return createHash("sha256")
    .update(String(text ?? ""))
    .digest("hex")
    .slice(0, 16);
}

function compositionHasImageRefs(composition) {
  if (!composition) return false;
  if (collectUnresolvedAssetRefs(composition).length > 0) return true;
  if (composition.background?.type === "image" && composition.background.asset) return true;
  if (
    composition.background?.type === "layered" &&
    Array.isArray(composition.background.layers) &&
    composition.background.layers.some((layer) => layer?.type === "image" && layer.asset)
  ) {
    return true;
  }
  return Array.isArray(composition.elements)
    ? composition.elements.some(
        (el) => (el.type === "image" || el.type === "background") && el.asset,
      )
    : false;
}

async function resolveSceneScriptDrivenMedia({
  mediaProvider,
  scene,
  scriptTitle,
  mediaPreference,
  excludeIds,
  shot,
  shotCount = 1,
}) {
  const description =
    shot?.description ||
    scene.visualDescription ||
    scene.narration ||
    scriptTitle ||
    "Scene visual";
  const requestInput = {
    description,
    generationRequest: scene.narration || description,
    aspectRatio: "9:16",
    style: scene.mood,
    excludeIds: [...excludeIds],
    fallbackQuery: scriptTitle || undefined,
    ...(shot ? { shotQuery: shot.query, requiredTerms: shot.requiredTerms } : {}),
  };

  if (mediaPreference !== "image-only" && typeof mediaProvider.resolveVideo === "function") {
    try {
      return await mediaProvider.resolveVideo({
        ...requestInput,
        minDurationSec: Math.min(8, Math.max(2, Number(scene.duration ?? 4) / shotCount)),
      });
    } catch (error) {
      if (error?.code !== "MEDIA_NOT_FOUND") {
        throw error;
      }
    }
  }

  return mediaProvider.resolveImage(requestInput);
}

/** Creates the persistent, injectable BullMQ processor for Phase 3B media, TTS, and subtitles. */
export function createMediaPrepareProcessor({
  database = prisma,
  mediaProviderFactory = createConfiguredMediaProvider,
  ttsProviderFactory = createConfiguredTTSProvider,
  llmProviderFactory = createConfiguredLLMProvider,
  storageFactory = createConfiguredAssetStorage,
  canvasRenderFn = renderCanvasAnimationToMp4,
  ffmpegBin = workerConfig.ffmpegBinPath,
  chromeBin = workerConfig.chromeBinPath,
  wordsPerMinute = workerConfig.scriptWordsPerMinute,
  log = logger,
} = {}) {
  return async function processMediaPrepare(job) {
    const payload = mediaPrepareJobPayloadSchema.parse(job.data);
    const storedJob = await database.generationJob.findFirst({
      where: { id: payload.generationJobId, userId: payload.userId, projectId: payload.projectId },
    });
    if (!storedJob) throw new Error("Media preparation job record does not exist.");
    const direct = storedJob.input?.kind === "short-generation";

    const script = await database.generatedScript.findFirst({
      where: {
        id: payload.generatedScriptId,
        userId: payload.userId,
        projectId: payload.projectId,
        ...(direct
          ? { videos: { some: { userId: payload.userId, generationJobId: storedJob.id } } }
          : { status: "APPROVED" }),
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
        attempts: { increment: direct && !storedJob.input.scriptId ? 0 : 1 },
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
      (script.visualCompositions ?? []).map((record) => [record.scriptSceneId, record]),
    );
    const createdAssetIds = [];
    let imageCount = 0;
    let videoClipCount = 0;
    let audioCount = 0;
    let subtitleAssetId = null;
    let shotPlan;
    const missingShots = [];
    const fallbackScenes = [];

    try {
      const existingAudio = await database.generatedAsset.findMany({
        where: {
          userId: payload.userId,
          generatedScriptId: script.id,
          type: "AUDIO",
        },
      });
      const existingAudioByScene = new Map(
        existingAudio
          .filter((asset) => asset.type === "AUDIO")
          .map((asset) => [asset.scriptSceneId, asset]),
      );

      async function prepareAudioAssets() {
        if (!options.generateAudio) return;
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

      if (options.generateImages && options.visualMode === "storyboard") {
        shotPlan =
          storedJob.result?.shotPlan ??
          (options.stockQuery
            ? {
                scenes: [
                  {
                    sceneId: payload.targetSceneId,
                    mode: "stock",
                    shots: [
                      {
                        description: options.stockQuery,
                        query: options.stockQuery,
                        requiredTerms: [],
                      },
                    ],
                  },
                ],
              }
            : await planShortShots({ script, provider: llmProviderFactory() }));
        await database.generationJob.update({
          where: { id: storedJob.id },
          data: { result: { kind: "media-prepare", scriptId: script.id, shotPlan } },
        });
      }
      const plansByScene = new Map(shotPlan?.scenes.map((scene) => [scene.sceneId, scene]));
      const canvasScenes = targetScenes.filter(
        (scene) =>
          options.visualMode === "ai-animation" || plansByScene.get(scene.id)?.mode === "animation",
      );
      const audioFirst = canvasScenes.length > 0 || Boolean(shotPlan && !options.stockQuery);
      if (audioFirst) {
        await database.generationJob.update({
          where: { id: storedJob.id },
          data: { currentStage: "tts-audio", progress: 15 },
        });
        await job.updateProgress(15);
        await prepareAudioAssets();
      }

      async function prepareCanvasScenes(scenes, stockFallbackReason) {
        await database.generationJob.update({
          where: { id: storedJob.id },
          data: { currentStage: "ai-animation", progress: 40 },
        });
        await job.updateProgress(40);

        const llmProvider = stockFallbackReason ? { name: "mock" } : llmProviderFactory();
        const existingVisualAssets = (
          await database.generatedAsset.findMany({
            where: {
              userId: payload.userId,
              generatedScriptId: script.id,
              type: { in: ["IMAGE", "VIDEO_CLIP"] },
            },
          })
        ).filter((asset) => asset.type === "IMAGE" || asset.type === "VIDEO_CLIP");

        let previousVisualSummary = null;
        for (const scene of scenes) {
          const index = script.scenes.findIndex(({ id }) => id === scene.id);
          const plannedDescription = plansByScene.get(scene.id)?.shots[0].description;
          const animationScene = plannedDescription
            ? { ...scene, visualDescription: plannedDescription }
            : scene;
          const audioDurationMs = existingAudioByScene.get(scene.id)?.metadata?.durationMs;
          const durationSec = Math.max(
            1,
            Number(audioDurationMs || Number(scene.duration ?? 5) * 1_000) / 1_000,
          );
          const sceneHash = hashText(
            `ai-canvas:${stockFallbackReason ?? ""}:${durationSec.toFixed(2)}:${scene.narration}:${animationScene.visualDescription ?? ""}`,
          );
          const existingForScene = existingVisualAssets.find(
            (asset) =>
              asset.scriptSceneId === scene.id &&
              asset.type === "VIDEO_CLIP" &&
              asset.status === "READY" &&
              asset.provider === "ai-canvas" &&
              asset.metadata?.sceneHash === sceneHash,
          );
          if (
            existingForScene &&
            (!options.force || existingForScene.generationJobId === storedJob.id)
          ) {
            createdAssetIds.push(existingForScene.id);
            videoClipCount += 1;
            previousVisualSummary =
              existingForScene.metadata?.visualSummary ?? previousVisualSummary;
            continue;
          }

          let planned = await planSceneCanvasAnimation({
            llmProvider,
            script,
            scene: animationScene,
            sceneIndex: index,
            durationSec,
            previousVisualSummary,
          });

          let rendered;
          try {
            rendered = await canvasRenderFn({
              renderBody: planned.renderBody,
              durationSec,
              ffmpegBin,
              chromeBin,
            });
          } catch (error) {
            if (error?.code === "CANVAS_RUNTIME_ERROR" && !planned.isFallback) {
              const repaired = await planSceneCanvasAnimation({
                llmProvider,
                script,
                scene: animationScene,
                sceneIndex: index,
                durationSec,
                previousVisualSummary,
                initialRepairError: error.message,
                initialBrokenBody: planned.renderBody,
              });
              try {
                rendered = await canvasRenderFn({
                  renderBody: repaired.renderBody,
                  durationSec,
                  ffmpegBin,
                  chromeBin,
                });
                planned = repaired;
              } catch {
                const fallbackBody = buildFallbackCanvasBody({
                  title: script.title,
                  narration: scene.narration,
                  visualDescription: animationScene.visualDescription,
                });
                rendered = await canvasRenderFn({
                  renderBody: fallbackBody,
                  durationSec,
                  ffmpegBin,
                  chromeBin,
                });
                planned = { ...repaired, renderBody: fallbackBody, isFallback: true };
              }
            } else {
              throw error;
            }
          }

          const storageKey = `${script.projectId}/${script.id}/clips/scene-${scene.sceneNumber}.mp4`;
          const stored = await storage.putObject({ key: storageKey, body: rendered.bytes });
          const assetKey = `video-clip:scene:${scene.id}`;

          if (typeof database.generatedAsset.deleteMany === "function") {
            await database.generatedAsset.deleteMany({
              where: {
                userId: payload.userId,
                generatedScriptId: script.id,
                scriptSceneId: scene.id,
                OR: [
                  { assetKey: `image:scene:${scene.id}:main` },
                  { assetKey: { startsWith: `storyboard:scene:${scene.id}:` } },
                ],
              },
            });
          }

          const metadata = {
            isMock: false,
            title: planned.title,
            visualSummary: planned.visualSummary,
            durationSec,
            width: rendered.width ?? 1080,
            height: rendered.height ?? 1920,
            sceneNumber: scene.sceneNumber,
            sceneHash,
            isFallback: Boolean(planned.isFallback),
            visualMode: "ai-animation",
            attribution: stockFallbackReason
              ? "Illustration used because stock was unavailable"
              : "Generated Canvas Animation",
            ...(stockFallbackReason ? { stockFallbackReason } : {}),
          };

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
              type: "VIDEO_CLIP",
              status: "READY",
              provider: "ai-canvas",
              storageKey: stored.storageKey,
              mimeType: "video/mp4",
              sizeBytes: BigInt(stored.sizeBytes),
              metadata,
              errorMessage: null,
            },
            update: {
              generationJobId: storedJob.id,
              type: "VIDEO_CLIP",
              status: "READY",
              provider: "ai-canvas",
              storageKey: stored.storageKey,
              mimeType: "video/mp4",
              sizeBytes: BigInt(stored.sizeBytes),
              metadata,
              errorMessage: null,
            },
          });
          createdAssetIds.push(saved.id);
          videoClipCount += 1;
          previousVisualSummary = planned.visualSummary;

          const sceneProgress = 40 + Math.round(((scenes.indexOf(scene) + 1) / scenes.length) * 32);
          await job.updateProgress(sceneProgress);
          await database.generationJob.update({
            where: { id: storedJob.id },
            data: { progress: sceneProgress },
          });
        }
      }
      if (options.generateImages) {
        if (canvasScenes.length) await prepareCanvasScenes(canvasScenes);
        const stockScenes = targetScenes.filter((scene) => !canvasScenes.includes(scene));
        if (stockScenes.length) {
          const mediaProvider = mediaProviderFactory();
          const useTemplateMode =
            options.visualMode === "template"
              ? true
              : ["script-driven", "storyboard"].includes(options.visualMode)
                ? false
                : targetScenes.some((scene) => {
                    const visualRecord = compositionByScene.get(scene.id);
                    return (
                      visualRecord?.status === "READY" &&
                      compositionHasImageRefs(visualRecord.composition)
                    );
                  });

          if (useTemplateMode) {
            for (const scene of stockScenes) {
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
          } else {
            const existingVisualAssets = (
              await database.generatedAsset.findMany({
                where: {
                  userId: payload.userId,
                  generatedScriptId: script.id,
                  type: { in: ["IMAGE", "VIDEO_CLIP"] },
                },
              })
            ).filter((asset) => asset.type === "IMAGE" || asset.type === "VIDEO_CLIP");

            const usedProviderIds = new Set(
              existingVisualAssets
                .filter(
                  (asset) =>
                    asset.status === "READY" &&
                    (asset.provider === mediaProvider.name ||
                      (mediaProvider.name === "openverse" &&
                        asset.provider === "wikimedia-commons")) &&
                    !targetScenes.some((scene) => scene.id === asset.scriptSceneId) &&
                    asset.metadata?.providerAssetId,
                )
                .map((asset) => String(asset.metadata.providerAssetId)),
            );

            for (const scene of stockScenes) {
              const plannedShots = plansByScene.get(scene.id)?.shots;
              for (const [shotIndex, shot] of (plannedShots ?? [null]).entries()) {
                const description =
                  shot?.description ||
                  scene.visualDescription ||
                  scene.narration ||
                  script.title ||
                  "Scene visual";
                const descriptionHash = hashText(
                  shot
                    ? JSON.stringify([
                        mediaProvider.name,
                        options.mediaPreference,
                        shot,
                        shotIndex,
                        plannedShots.length,
                      ])
                    : `${mediaProvider.name}:${options.mediaPreference}:${description}`,
                );
                const existingForScene = existingVisualAssets.find(
                  (asset) =>
                    asset.scriptSceneId === scene.id &&
                    asset.status === "READY" &&
                    (asset.provider === mediaProvider.name ||
                      (mediaProvider.name === "openverse" &&
                        asset.provider === "wikimedia-commons")) &&
                    (!shot || asset.generationJobId === storedJob.id) &&
                    asset.metadata?.descriptionHash === descriptionHash,
                );
                if (existingForScene && (shot || !options.force)) {
                  if (existingForScene.metadata?.providerAssetId) {
                    usedProviderIds.add(String(existingForScene.metadata.providerAssetId));
                  }
                  createdAssetIds.push(existingForScene.id);
                  if (existingForScene.type === "VIDEO_CLIP") videoClipCount += 1;
                  else imageCount += 1;
                  continue;
                }

                let resolved;
                try {
                  resolved = await resolveSceneScriptDrivenMedia({
                    mediaProvider,
                    scene,
                    scriptTitle: script.title,
                    mediaPreference: options.mediaPreference,
                    excludeIds: usedProviderIds,
                    shot,
                    shotCount: plannedShots?.length,
                  });
                } catch (error) {
                  if (shot && error?.code?.startsWith("MEDIA_")) {
                    if (shotIndex === 0 && !options.stockQuery) {
                      await prepareCanvasScenes([scene], error.code);
                      fallbackScenes.push(scene.sceneNumber);
                      break;
                    }
                    missingShots.push({
                      sceneNumber: scene.sceneNumber,
                      shotIndex,
                      description,
                      query: shot.query,
                      reason: error.code,
                    });
                    if (shotIndex === 0) break;
                    continue;
                  }
                  if (!error?.code?.startsWith("MEDIA_") || options.visualMode !== "script-driven")
                    throw error;
                  log.info(
                    { scriptId: script.id, sceneNumber: scene.sceneNumber, reason: error.code },
                    "Stock visual unavailable; generating scene animations",
                  );
                  return processMediaPrepare({
                    data: {
                      ...job.data,
                      options: { ...options, visualMode: "ai-animation", force: false },
                    },
                    updateProgress: (value) => job.updateProgress(value),
                  });
                }
                if (resolved.providerAssetId) {
                  usedProviderIds.add(String(resolved.providerAssetId));
                }

                const isVideoClip = String(resolved.mimeType ?? "").startsWith("video/");
                const assetType = isVideoClip ? "VIDEO_CLIP" : "IMAGE";
                const primaryKey = isVideoClip
                  ? `video-clip:scene:${scene.id}`
                  : `image:scene:${scene.id}:main`;
                const additionalShotKey = `storyboard:scene:${scene.id}:1`;
                const assetKey = shotIndex === 0 ? primaryKey : additionalShotKey;
                const oppositeKey = isVideoClip
                  ? `image:scene:${scene.id}:main`
                  : `video-clip:scene:${scene.id}`;
                const extension =
                  visualMimeToExtension[resolved.mimeType] ?? (isVideoClip ? "mp4" : "bin");
                const storageKey = shot
                  ? `${script.projectId}/${script.id}/shots/${storedJob.id}-${scene.sceneNumber}-${shotIndex}.${extension}`
                  : isVideoClip
                    ? `${script.projectId}/${script.id}/clips/scene-${scene.sceneNumber}.${extension}`
                    : `${script.projectId}/${script.id}/images/scene-${scene.sceneNumber}-main.${extension}`;
                const stored = await storage.putObject({ key: storageKey, body: resolved.bytes });

                const metadata = {
                  ...(resolved.metadata ?? {}),
                  width: resolved.width,
                  height: resolved.height,
                  durationSec: resolved.durationSec,
                  license: resolved.license,
                  attribution: resolved.attribution,
                  description,
                  descriptionHash,
                  providerAssetId: resolved.providerAssetId,
                  sceneNumber: scene.sceneNumber,
                  visualMode: shot ? "storyboard" : "script-driven",
                  ...(shot
                    ? { shotIndex, shotCount: plannedShots.length, shotQuery: shot.query }
                    : {}),
                };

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
                    type: assetType,
                    status: "READY",
                    provider: resolved.provider,
                    storageKey: stored.storageKey,
                    mimeType: resolved.mimeType,
                    sizeBytes: BigInt(stored.sizeBytes),
                    metadata,
                    errorMessage: null,
                  },
                  update: {
                    generationJobId: storedJob.id,
                    type: assetType,
                    status: "READY",
                    provider: resolved.provider,
                    storageKey: stored.storageKey,
                    mimeType: resolved.mimeType,
                    sizeBytes: BigInt(stored.sizeBytes),
                    metadata,
                    errorMessage: null,
                  },
                });
                if (shotIndex === 0 && typeof database.generatedAsset.deleteMany === "function") {
                  await database.generatedAsset.deleteMany({
                    where: {
                      userId: payload.userId,
                      generatedScriptId: script.id,
                      scriptSceneId: scene.id,
                      assetKey: { in: [oppositeKey, additionalShotKey] },
                    },
                  });
                }
                createdAssetIds.push(saved.id);
                if (isVideoClip) videoClipCount += 1;
                else imageCount += 1;
              }
            }
          }
        }
      }

      if (!audioFirst) {
        await job.updateProgress(40);
        await database.generationJob.update({
          where: { id: storedJob.id },
          data: { currentStage: "tts-audio", progress: 40 },
        });
        await prepareAudioAssets();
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
        videoClipCount,
        audioCount,
        subtitleAssetId,
        ...(shotPlan ? { shotPlan, missingShots, fallbackScenes } : {}),
      };
      if (direct) {
        if (shotPlan)
          await database.generationJob.update({
            where: { id: storedJob.id },
            data: { result },
          });
        return result;
      }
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
          videoClipCount,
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
