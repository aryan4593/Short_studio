import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createLocalAssetStorage, normalizeStorageKey } from "@shorts/shared/storage";
import { MockMediaProvider } from "@shorts/ai-providers";
import {
  buildTemplateElements,
  defaultContinuity,
  formatSrt,
  formatVtt,
  generateSceneSubtitleCues,
  resolveCompositionAssets,
  splitCaptionChunks,
  visualTemplateRegistry,
} from "../src/index.js";

test("subtitle generator aligns short caption chunks to actual scene audio durations", () => {
  const chunks = splitCaptionChunks("Black holes warp space. Time slows near the horizon.", {
    maxWordsPerCue: 4,
  });
  assert.ok(chunks.length >= 2);

  const track = generateSceneSubtitleCues({
    scenes: [
      { id: "s1", sceneNumber: 1, duration: 5, narration: "Black holes warp space." },
      { id: "s2", sceneNumber: 2, duration: 4, narration: "Time slows near the horizon." },
    ],
    sceneDurationsMs: { s1: 3_200, s2: 4_100 },
  });

  assert.equal(track.totalDurationMs, 7_300);
  assert.ok(track.cueCount >= 2);
  assert.equal(track.cues[0].startMs, 0);
  assert.equal(track.cues[track.cues.length - 1].endMs, 7_300);

  const vtt = formatVtt(track.cues);
  const srt = formatSrt(track.cues);
  assert.match(vtt, /^WEBVTT\n\n00:00:00\.000 --> /u);
  assert.match(srt, /^1\n00:00:00,000 --> /u);
});

test("resolveCompositionAssets resolves unresolved image slots and persists files safely", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "shorts-media-test-"));
  try {
    const storage = createLocalAssetStorage({ rootDir: tempRoot });
    const mediaProvider = new MockMediaProvider();
    const continuity = defaultContinuity("documentary");
    const composition = {
      sceneId: "scene-1",
      schemaVersion: "1.1",
      duration: 6,
      aspectRatio: "9:16",
      visualStyleId: "documentary",
      visualContinuity: continuity,
      templateId: "TitleReveal",
      templateConfig: { title: "Black Holes" },
      background: {
        type: "image",
        asset: { status: "unresolved", description: "Deep space black hole accretion disk" },
        fit: "cover",
        overlayOpacity: 0.2,
      },
      elements: [
        ...buildTemplateElements(
          "TitleReveal",
          { title: "Black Holes" },
          continuity.palette,
          6,
          visualTemplateRegistry.get("TitleReveal").defaultAnimation,
        ),
        {
          id: "hero-photo",
          type: "image",
          asset: { status: "unresolved", description: "Gravitational lensing ring" },
          position: { x: 50, y: 74 },
          dimensions: { width: 44, height: 24 },
          layer: "midground",
          style: { fit: "cover", opacity: 0.9, cornerRadius: 8 },
          animation: { type: "fade", durationMs: 400, delayMs: 0 },
          zIndex: 20,
        },
      ],
      animation: {
        entry: { type: "fade", durationMs: 400, delayMs: 0, easing: "ease-out" },
        exit: { type: "fade", durationMs: 300, delayMs: 0, easing: "ease-out" },
      },
      camera: {
        movement: "static",
        start: { x: 50, y: 50, scale: 1 },
        end: { x: 50, y: 50, scale: 1 },
        durationMs: 6_000,
        delayMs: 0,
        easing: "ease-in-out",
      },
      transition: { type: "cut", durationMs: 0 },
      selectionRationale: "Strong title intro with supporting space imagery.",
    };

    let seq = 0;
    const result = await resolveCompositionAssets({
      composition,
      mediaProvider,
      storage,
      projectId: "proj-1",
      scriptId: "script-1",
      sceneId: "scene-1",
      persistAsset: async () => ({ id: `asset-${++seq}` }),
    });

    assert.equal(result.resolvedAssets.length, 2);
    assert.equal(result.composition.elements[1].asset.status, "stored");
    assert.equal(result.composition.elements[1].asset.storageAssetId, "asset-1");
    assert.equal(result.composition.background.asset.status, "stored");
    assert.equal(result.composition.background.asset.storageAssetId, "asset-2");
    assert.equal(await storage.exists(result.resolvedAssets[0].storageKey), true);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("storage rejects path traversal keys", () => {
  assert.throws(() => normalizeStorageKey("../secret.txt"));
  assert.throws(() => normalizeStorageKey("proj/../../etc/passwd"));
  assert.equal(normalizeStorageKey("/proj-1/script-1/audio.wav"), "proj-1/script-1/audio.wav");
});
