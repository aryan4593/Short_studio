import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createLocalAssetStorage } from "@shorts/shared/storage";
import { MockMediaProvider, MockTTSProvider } from "@shorts/ai-providers";
import { buildTemplateElements, defaultContinuity, visualTemplateRegistry } from "@shorts/ai-core";
import { createMediaPrepareProcessor } from "../src/processors/mediaPrepareProcessor.js";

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
