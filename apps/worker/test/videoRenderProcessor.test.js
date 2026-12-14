import test from "node:test";
import assert from "node:assert/strict";
import { createVideoRenderProcessor } from "../src/processors/videoRenderProcessor.js";

test("videoRenderProcessor renders video and completes Video + GenerationJob records", async () => {
  const jobUpdates = [];
  const videoUpdates = [];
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
    video: {
      findFirst: async () => ({
        id: "vid-1",
        userId: "user-a",
        projectId: "proj-1",
        generatedScriptId: "script-1",
        status: "QUEUED",
      }),
      update: async ({ data }) => videoUpdates.push(data),
    },
    generatedScript: {
      findFirst: async () => ({
        id: "script-1",
        userId: "user-a",
        projectId: "proj-1",
        status: "APPROVED",
        scenes: [{ id: "sc-1", sceneNumber: 1, duration: 5, narration: "Hello." }],
        visualCompositions: [],
        generatedAssets: [],
      }),
    },
    $transaction: async (callback) =>
      callback({
        generationJob: { update: async ({ data }) => jobUpdates.push(data) },
        video: { update: async ({ data }) => videoUpdates.push(data) },
      }),
  };

  const processor = createVideoRenderProcessor({
    database,
    storageFactory: () => ({}),
    renderFn: async ({ onProgress }) => {
      await onProgress(60);
      return {
        storageKey: "proj-1/script-1/videos/vid-1.mp4",
        sizeBytes: 12_345,
        mimeType: "video/mp4",
        probe: {
          durationMs: 5_000,
          width: 1080,
          height: 1920,
          frameRate: 30,
          hasVideo: true,
          hasAudio: true,
          videoCodec: "h264",
          audioCodec: "aac",
          fileSizeBytes: 12_345,
        },
        quality: { ok: true, issues: [], probe: {} },
      };
    },
    log: { info() {} },
  });

  const result = await processor({
    data: {
      generationJobId: "job-1",
      userId: "user-a",
      projectId: "proj-1",
      generatedScriptId: "script-1",
      videoId: "vid-1",
      options: {},
    },
    updateProgress: async () => {},
  });

  assert.equal(result.videoId, "vid-1");
  assert.equal(videoUpdates[videoUpdates.length - 1].status, "COMPLETED");
  assert.equal(videoUpdates[videoUpdates.length - 1].sizeBytes, 12_345n);
  assert.equal(jobUpdates[jobUpdates.length - 1].status, "COMPLETED");
});
