import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createLocalAssetStorage } from "@shorts/shared/storage";
import { createVideoService } from "../src/services/videoService.js";
import { createVideosController } from "../src/controllers/videosController.js";

const ownedScript = {
  id: "script-1",
  userId: "user-a",
  projectId: "proj-1",
  status: "APPROVED",
  scenes: [{ id: "scene-1", sceneNumber: 1, duration: 5 }],
};

function makeDatabase({ script = ownedScript, videos = [] } = {}) {
  const jobs = [];
  let jobSeq = 0;
  let videoSeq = 0;
  return {
    jobs,
    videos,
    generatedScript: {
      findFirst: async ({ where }) =>
        where.id === script?.id && where.userId === script?.userId ? script : null,
    },
    generationJob: {
      findUnique: async ({ where }) =>
        jobs.find(
          (job) =>
            job.userId === where.userId_idempotencyKey.userId &&
            job.idempotencyKey === where.userId_idempotencyKey.idempotencyKey,
        ) ?? null,
      findMany: async () => jobs.filter((job) => ["QUEUED", "ACTIVE"].includes(job.status)),
    },
    video: {
      findFirst: async ({ where }) =>
        videos.find(
          (video) =>
            (!where.id || video.id === where.id) &&
            (!where.generationJobId || video.generationJobId === where.generationJobId) &&
            video.userId === where.userId &&
            (!where.generatedScriptId || video.generatedScriptId === where.generatedScriptId),
        ) ?? null,
      findMany: async ({ where }) =>
        videos.filter(
          (video) =>
            video.userId === where.userId && video.generatedScriptId === where.generatedScriptId,
        ),
    },
    $transaction: async (callback) =>
      callback({
        generationJob: {
          create: async ({ data }) => {
            const job = { id: `video-job-${++jobSeq}`, ...data };
            jobs.push(job);
            return job;
          },
          update: async () => {},
        },
        video: {
          create: async ({ data }) => {
            const video = {
              id: `video-${++videoSeq}`,
              ...data,
              createdAt: new Date(),
              updatedAt: new Date(),
            };
            videos.push(video);
            return video;
          },
          update: async () => {},
        },
      }),
  };
}

test("video service requires ownership and approved script before rendering", async () => {
  const queued = [];
  const service = createVideoService({
    database: makeDatabase({ script: null }),
    queue: { add: async (...args) => queued.push(args) },
  });
  await assert.rejects(
    service.renderForScript("user-b", "script-1", {
      idempotencyKey: "00000000-0000-4000-8000-000000000001",
    }),
    (error) => error.status === 404,
  );
  assert.equal(queued.length, 0);

  const draftService = createVideoService({
    database: makeDatabase({ script: { ...ownedScript, status: "DRAFT" } }),
    queue: { add: async (...args) => queued.push(args) },
  });
  await assert.rejects(
    draftService.renderForScript("user-a", "script-1", {
      idempotencyKey: "00000000-0000-4000-8000-000000000002",
    }),
    (error) => error.status === 409,
  );
});

test("video service enqueues idempotently, serializes BigInt, and supports Range streaming", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "shorts-api-video-"));
  try {
    const storage = createLocalAssetStorage({ rootDir: tempRoot });
    await storage.putObject({
      key: "proj-1/script-1/videos/v1.mp4",
      body: Buffer.from("0123456789"),
    });

    const database = makeDatabase({
      videos: [
        {
          id: "v1",
          userId: "user-a",
          projectId: "proj-1",
          generatedScriptId: "script-1",
          generationJobId: "older-job",
          storageKey: "proj-1/script-1/videos/v1.mp4",
          mimeType: "video/mp4",
          sizeBytes: 10n,
          durationMs: 4000,
          width: 1080,
          height: 1920,
          frameRate: 30,
          status: "COMPLETED",
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    });
    const queued = [];
    const service = createVideoService({
      database,
      storage,
      queue: { add: async (...args) => queued.push(args) },
    });

    const first = await service.renderForScript("user-a", "script-1", {
      idempotencyKey: "00000000-0000-4000-8000-000000000020",
    });
    assert.equal(first.reused, false);
    assert.equal(queued[0][0], "video.render");

    const second = await service.renderForScript("user-a", "script-1", {
      idempotencyKey: "00000000-0000-4000-8000-000000000020",
    });
    assert.equal(second.reused, true);
    assert.equal(queued.length, 1);

    const listed = await service.listForScript("user-a", "script-1");
    assert.equal(listed.videos[0].sizeBytes, 10);

    const controller = createVideosController({ service });
    const headers = {};
    let statusCode = 200;
    let sentBody;
    await controller.getContent(
      {
        params: { scriptId: "script-1", videoId: "v1" },
        authUserId: "user-a",
        get: (name) => (name === "Range" ? "bytes=2-5" : undefined),
      },
      {
        setHeader(k, v) {
          headers[k] = v;
        },
        status(code) {
          statusCode = code;
          return this;
        },
        send(buf) {
          sentBody = buf;
          return buf;
        },
      },
    );
    assert.equal(statusCode, 206);
    assert.equal(headers["Content-Range"], "bytes 2-5/10");
    assert.equal(sentBody.toString("utf8"), "2345");
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});
