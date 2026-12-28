import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createLocalAssetStorage } from "@shorts/shared/storage";
import { MockMediaProvider, MockTTSProvider } from "@shorts/ai-providers";
import {
  buildFallbackCanvasBody,
  buildTemplateElements,
  defaultContinuity,
  visualTemplateRegistry,
} from "@shorts/ai-core";
import { createMediaPrepareProcessor } from "../src/processors/mediaPrepareProcessor.js";

test("storyboard keeps matched shots and illustrates only scenes missing primary stock", async () => {
  const makeShot = (query) => ({ description: query, query, requiredTerms: [query] });
  const shots = ["Kyoto", "Sakura", "Mount Fuji"].map(makeShot);
  const rows = [];
  const searches = [];
  const processor = createMediaPrepareProcessor({
    database: {
      generationJob: {
        findFirst: async () => ({
          id: "job",
          result: {
            shotPlan: {
              scenes: [
                { sceneId: "scene-1", mode: "stock", shots: shots.slice(0, 2) },
                { sceneId: "scene-2", mode: "stock", shots: shots.slice(2) },
              ],
            },
          },
        }),
        update: async () => {},
      },
      generatedScript: {
        findFirst: async () => ({
          id: "script",
          projectId: "project",
          scenes: [1, 2].map((n) => ({ id: `scene-${n}`, sceneNumber: n, duration: 5 })),
        }),
      },
      generatedAsset: {
        findMany: async () => [],
        upsert: async ({ create }) => {
          rows.push(create);
          return { ...create, id: create.assetKey };
        },
      },
    },
    storageFactory: () => ({
      putObject: async ({ key, body }) => ({ storageKey: key, sizeBytes: body.length }),
    }),
    mediaProviderFactory: () => ({
      name: "pixabay",
      async resolveImage({ shotQuery, requiredTerms, excludeIds }) {
        searches.push([shotQuery, requiredTerms, excludeIds]);
        if (shotQuery === "Mount Fuji")
          throw Object.assign(new Error("No results"), { code: "MEDIA_NOT_FOUND" });
        return {
          bytes: Buffer.from("image"),
          mimeType: "image/jpeg",
          provider: "pixabay",
          providerAssetId: shotQuery,
        };
      },
    }),
    canvasRenderFn: async ({ renderBody }) => {
      assert.match(renderBody, /CONCEPT VISUAL/);
      return { bytes: Buffer.from("animation"), width: 1080, height: 1920 };
    },
    log: { info() {} },
  });
  const result = await processor({
    data: {
      generationJobId: "job",
      generatedScriptId: "script",
      userId: "user",
      projectId: "project",
      options: { visualMode: "storyboard", generateAudio: false, generateSubtitles: false },
    },
    updateProgress: async () => {},
  });
  assert.deepEqual(searches[1], ["Sakura", ["Sakura"], ["Kyoto"]]);
  assert.equal(result.imageCount, 2);
  assert.deepEqual(
    rows
      .filter(({ type }) => type === "IMAGE")
      .map(({ metadata }) => [metadata.shotIndex, metadata.shotCount]),
    [
      [0, 2],
      [1, 2],
    ],
  );
  assert.equal(new Set(rows.map(({ storageKey }) => storageKey)).size, 3);
  assert.deepEqual(result.missingShots, []);
  assert.deepEqual(result.fallbackScenes, [2]);
  assert.equal(rows[2].metadata.stockFallbackReason, "MEDIA_NOT_FOUND");
});

test("missing stock visuals fall back to a generated animation", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "shorts-stock-fallback-"));
  try {
    let errorCode = "MEDIA_NOT_FOUND";
    const assets = [];
    const database = {
      generationJob: {
        findFirst: async () => ({
          id: "job",
          userId: "user",
          projectId: "project",
          input: { kind: "media-prepare" },
        }),
        update: async () => ({}),
      },
      generatedScript: {
        findFirst: async () => ({
          id: "script",
          projectId: "project",
          title: "Imaginary city",
          status: "APPROVED",
          language: "English",
          scenes: [
            {
              id: "scene",
              sceneNumber: 1,
              duration: 5,
              narration: "Explore an imaginary city.",
              visualDescription: "A floating city made of glass",
              mood: "dreamy",
            },
          ],
          visualCompositions: [],
        }),
      },
      generatedAsset: {
        findMany: async () => assets,
        deleteMany: async () => ({ count: 0 }),
        upsert: async ({ create }) => {
          const asset = { id: "asset-1", ...create };
          assets.push(asset);
          return asset;
        },
      },
    };
    const processor = createMediaPrepareProcessor({
      database,
      storageFactory: () => createLocalAssetStorage({ rootDir: tempRoot }),
      mediaProviderFactory: () => ({
        name: "openverse",
        async resolveImage() {
          const error = new Error("No results");
          error.code = errorCode;
          throw error;
        },
      }),
      llmProviderFactory: () => ({ name: "mock" }),
      canvasRenderFn: async () => ({ bytes: Buffer.from("rendered"), width: 1080, height: 1920 }),
      log: { info() {} },
    });
    const job = {
      data: {
        generationJobId: "job",
        userId: "user",
        projectId: "project",
        generatedScriptId: "script",
        options: {
          visualMode: "script-driven",
          generateImages: true,
          generateAudio: false,
          generateSubtitles: false,
        },
      },
      updateProgress: async () => {},
    };
    const result = await processor(job);
    assert.equal(result.videoClipCount, 1);
    assert.equal(assets[0].provider, "ai-canvas");
    errorCode = "MEDIA_TIMEOUT";
    const retry = await processor(job);
    assert.equal(retry.videoClipCount, 1);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("mediaPrepareProcessor resolves visual images, synthesizes scene WAV audio, and writes subtitles", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "shorts-worker-media-"));
  try {
    const storage = createLocalAssetStorage({ rootDir: tempRoot });
    const assets = [];
    const jobUpdates = [];
    const updatedCompositions = [];
    let assetSeq = 0;

    const continuity = defaultContinuity("documentary");
    const composition = {
      sceneId: "scene-1",
      schemaVersion: "1.1",
      duration: 5,
      aspectRatio: "9:16",
      visualStyleId: "documentary",
      visualContinuity: continuity,
      templateId: "TitleReveal",
      templateConfig: { title: "Solar Storms" },
      background: {
        type: "image",
        asset: { status: "unresolved", description: "Solar flare erupting from the sun" },
        fit: "cover",
        overlayOpacity: 0.2,
      },
      elements: buildTemplateElements(
        "TitleReveal",
        { title: "Solar Storms" },
        continuity.palette,
        5,
        visualTemplateRegistry.get("TitleReveal").defaultAnimation,
      ),
      animation: {
        entry: { type: "fade", durationMs: 400, delayMs: 0, easing: "ease-out" },
        exit: { type: "fade", durationMs: 300, delayMs: 0, easing: "ease-out" },
      },
      camera: {
        movement: "static",
        start: { x: 50, y: 50, scale: 1 },
        end: { x: 50, y: 50, scale: 1 },
        durationMs: 5_000,
        delayMs: 0,
        easing: "ease-in-out",
      },
      transition: { type: "cut", durationMs: 0 },
      selectionRationale: "Dramatic opener over solar flare.",
    };

    const database = {
      generationJob: {
        findFirst: async () => ({
          id: "job-1",
          userId: "user-a",
          projectId: "proj-1",
          startedAt: null,
        }),
        update: async ({ data }) => jobUpdates.push(data),
      },
      generatedScript: {
        findFirst: async () => ({
          id: "script-1",
          userId: "user-a",
          projectId: "proj-1",
          status: "APPROVED",
          language: "English",
          scenes: [
            {
              id: "scene-1",
              sceneNumber: 1,
              duration: 5,
              narration: "A massive solar flare just hit Earth.",
            },
          ],
          visualCompositions: [
            {
              id: "comp-1",
              scriptSceneId: "scene-1",
              status: "READY",
              composition,
            },
          ],
        }),
      },
      visualComposition: {
        update: async ({ data }) => updatedCompositions.push(data.composition),
      },
      generatedAsset: {
        findMany: async () => assets.filter((item) => item.type === "AUDIO"),
        upsert: async ({ where, create, update }) => {
          const idx = assets.findIndex(
            (item) =>
              item.generatedScriptId === where.generatedScriptId_assetKey.generatedScriptId &&
              item.assetKey === where.generatedScriptId_assetKey.assetKey,
          );
          if (idx === -1) {
            const created = { id: `asset-${++assetSeq}`, ...create };
            assets.push(created);
            return created;
          }
          Object.assign(assets[idx], update);
          return assets[idx];
        },
      },
    };

    const processor = createMediaPrepareProcessor({
      database,
      mediaProviderFactory: () => new MockMediaProvider(),
      ttsProviderFactory: () => new MockTTSProvider(),
      storageFactory: () => storage,
      log: { info() {} },
    });

    const result = await processor({
      data: {
        generationJobId: "job-1",
        userId: "user-a",
        projectId: "proj-1",
        generatedScriptId: "script-1",
        options: { generateImages: true, generateAudio: true, generateSubtitles: true },
      },
      updateProgress: async () => {},
    });

    assert.equal(result.imageCount, 1);
    assert.equal(result.audioCount, 1);
    assert.ok(result.subtitleAssetId);
    assert.equal(updatedCompositions.length, 1);
    assert.equal(updatedCompositions[0].background.asset.status, "stored");
    assert.equal(assets.length, 3);
    assert.equal(await storage.exists(assets[0].storageKey), true);
    assert.equal(await storage.exists(assets[1].storageKey), true);
    assert.equal(await storage.exists(assets[2].storageKey), true);
    assert.equal(jobUpdates[jobUpdates.length - 1].status, "COMPLETED");
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("mediaPrepareProcessor resolves script-driven VIDEO_CLIPs without templates and avoids duplicate IDs", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "shorts-worker-script-driven-"));
  try {
    const storage = createLocalAssetStorage({ rootDir: tempRoot });
    const assets = [];
    const seenExcludeIds = [];
    let assetSeq = 0;

    const database = {
      generationJob: {
        findFirst: async () => ({
          id: "job-2",
          userId: "user-a",
          projectId: "proj-1",
          startedAt: null,
        }),
        update: async () => {},
      },
      generatedScript: {
        findFirst: async () => ({
          id: "script-2",
          userId: "user-a",
          projectId: "proj-1",
          title: "Goa Beaches",
          status: "APPROVED",
          language: "English",
          scenes: [
            {
              id: "sc-1",
              sceneNumber: 1,
              duration: 5,
              narration: "Golden sunrise hits Goa coastline.",
              visualDescription: "Turquoise waves and palm trees in Goa at sunrise",
              mood: "warm",
            },
            {
              id: "sc-2",
              sceneNumber: 2,
              duration: 5,
              narration: "Calm lagoons glow under twilight.",
              visualDescription: "Quiet beach lagoon sunset palms",
              mood: "serene",
            },
          ],
          visualCompositions: [],
        }),
      },
      generatedAsset: {
        findMany: async ({ where }) =>
          assets.filter(
            (item) => item.type !== "SUBTITLE" && (!where?.type || item.type === where.type),
          ),
        deleteMany: async () => {},
        upsert: async ({ where, create, update }) => {
          const idx = assets.findIndex(
            (item) =>
              item.generatedScriptId === where.generatedScriptId_assetKey.generatedScriptId &&
              item.assetKey === where.generatedScriptId_assetKey.assetKey,
          );
          if (idx === -1) {
            const created = { id: `asset-${++assetSeq}`, ...create };
            assets.push(created);
            return created;
          }
          Object.assign(assets[idx], update);
          return assets[idx];
        },
      },
    };

    let callIndex = 0;
    const mediaProvider = {
      name: "pexels",
      async resolveVideo({ excludeIds }) {
        seenExcludeIds.push(excludeIds);
        callIndex += 1;
        if (callIndex === 2) {
          const err = new Error("No video");
          err.code = "MEDIA_NOT_FOUND";
          throw err;
        }
        return {
          provider: "pexels",
          providerAssetId: "video:101",
          mimeType: "video/mp4",
          bytes: Buffer.from("mp4-clip"),
          width: 1080,
          height: 1920,
          durationSec: 6,
          attribution: "Video by Creator on Pexels",
        };
      },
      async resolveImage() {
        return {
          provider: "pexels",
          providerAssetId: "photo:202",
          mimeType: "image/jpeg",
          bytes: Buffer.from("jpg-photo"),
          width: 1080,
          height: 1920,
          attribution: "Photo by Photographer on Pexels",
        };
      },
    };

    const processor = createMediaPrepareProcessor({
      database,
      mediaProviderFactory: () => mediaProvider,
      ttsProviderFactory: () => new MockTTSProvider(),
      storageFactory: () => storage,
      log: { info() {} },
    });

    const result = await processor({
      data: {
        generationJobId: "job-2",
        userId: "user-a",
        projectId: "proj-1",
        generatedScriptId: "script-2",
        options: {
          visualMode: "script-driven",
          mediaPreference: "video-or-image",
          generateImages: true,
          generateAudio: true,
          generateSubtitles: true,
        },
      },
      updateProgress: async () => {},
    });

    assert.equal(result.videoClipCount, 1);
    assert.equal(result.imageCount, 1);
    assert.equal(result.audioCount, 2);
    assert.deepEqual(seenExcludeIds[1], ["video:101"]);
    const clipAsset = assets.find((a) => a.type === "VIDEO_CLIP");
    const imgAsset = assets.find((a) => a.type === "IMAGE");
    assert.ok(clipAsset);
    assert.ok(imgAsset);
    assert.equal(await storage.exists(clipAsset.storageKey), true);
    assert.equal(await storage.exists(imgAsset.storageKey), true);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("mediaPrepareProcessor aligns ai-animation clips to TTS duration, passes continuity, and repairs runtime errors", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "shorts-worker-ai-canvas-"));
  try {
    const storage = createLocalAssetStorage({ rootDir: tempRoot });
    const assets = [];
    const seenPrompts = [];
    let assetSeq = 0;

    const database = {
      generationJob: {
        findFirst: async () => ({
          id: "job-3",
          userId: "user-a",
          projectId: "proj-1",
          startedAt: null,
        }),
        update: async () => {},
      },
      generatedScript: {
        findFirst: async () => ({
          id: "script-3",
          userId: "user-a",
          projectId: "proj-1",
          title: "Graph BFS Explained",
          status: "APPROVED",
          language: "English",
          scenes: [
            {
              id: "sc-1",
              sceneNumber: 1,
              duration: 4,
              narration: "Start BFS at node A and enqueue its neighbors.",
              visualDescription: "Show graph nodes A, B, C and queue [A]",
              mood: "educational",
            },
            {
              id: "sc-2",
              sceneNumber: 2,
              duration: 4,
              narration: "Visit B and C level by level.",
              visualDescription: "Highlight edges A to B and A to C",
              mood: "educational",
            },
          ],
          visualCompositions: [],
        }),
      },
      generatedAsset: {
        findMany: async ({ where }) =>
          assets.filter((item) => !where?.type || item.type === where.type),
        deleteMany: async () => {},
        upsert: async ({ where, create, update }) => {
          const idx = assets.findIndex(
            (item) =>
              item.generatedScriptId === where.generatedScriptId_assetKey.generatedScriptId &&
              item.assetKey === where.generatedScriptId_assetKey.assetKey,
          );
          if (idx === -1) {
            const created = { id: `asset-${++assetSeq}`, ...create };
            assets.push(created);
            return created;
          }
          Object.assign(assets[idx], update);
          return assets[idx];
        },
      },
    };

    const llmProvider = {
      name: "groq",
      async generateStructuredOutput({ userPrompt }) {
        seenPrompts.push(userPrompt);
        if (seenPrompts.length === 1) {
          return {
            title: "BFS Start",
            visualSummary: "Graph A-B-C centered at (540,420)",
            renderBody: "ctx.fillRect(0,0,width,height); undefinedHelperCall();",
          };
        }
        return {
          title: "BFS Step",
          visualSummary: "Graph A-B-C centered at (540,420)",
          renderBody: buildFallbackCanvasBody({ title: "Graph BFS" }),
        };
      },
    };

    const renderDurations = [];
    let renderAttempts = 0;
    const canvasRenderFn = async ({ renderBody, durationSec }) => {
      renderAttempts += 1;
      renderDurations.push(durationSec);
      if (renderBody.includes("undefinedHelperCall")) {
        const err = new Error("undefinedHelperCall is not defined");
        err.code = "CANVAS_RUNTIME_ERROR";
        throw err;
      }
      return { bytes: Buffer.from("mp4-canvas"), width: 1080, height: 1920, durationSec };
    };

    const processor = createMediaPrepareProcessor({
      database,
      llmProviderFactory: () => llmProvider,
      ttsProviderFactory: () => ({
        name: "piper",
        async synthesize() {
          return {
            provider: "piper",
            voice: "en_US-lessac-medium",
            mimeType: "audio/wav",
            audioBytes: Buffer.from("RIFF"),
            durationMs: 3_250,
            sampleRate: 22_050,
            isMock: false,
          };
        },
      }),
      storageFactory: () => storage,
      canvasRenderFn,
      log: { info() {} },
    });

    const result = await processor({
      data: {
        generationJobId: "job-3",
        userId: "user-a",
        projectId: "proj-1",
        generatedScriptId: "script-3",
        options: {
          visualMode: "ai-animation",
          generateImages: true,
          generateAudio: true,
          generateSubtitles: true,
        },
      },
      updateProgress: async () => {},
    });

    assert.equal(result.videoClipCount, 2);
    assert.equal(result.audioCount, 2);
    assert.equal(renderAttempts, 3);
    assert.equal(renderDurations[0], 3.25);
    assert.match(seenPrompts[1], /REPAIR NEEDED/u);
    assert.match(seenPrompts[2], /Graph A-B-C centered at \(540,420\)/u);
    const clipAssets = assets.filter((item) => item.type === "VIDEO_CLIP");
    assert.equal(clipAssets.length, 2);
    assert.equal(clipAssets[0].provider, "ai-canvas");
    assert.equal(await storage.exists(clipAssets[0].storageKey), true);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});
