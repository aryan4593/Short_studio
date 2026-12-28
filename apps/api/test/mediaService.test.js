import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createLocalAssetStorage } from "@shorts/shared/storage";
import { createMediaService } from "../src/services/mediaService.js";
import { createMediaController } from "../src/controllers/mediaController.js";

const ownedScript = {
  id: "script-1",
  userId: "user-a",
  projectId: "proj-1",
  status: "APPROVED",
  scenes: [{ id: "scene-1", sceneNumber: 1, duration: 5 }],
};

function makeDatabase({ script = ownedScript, assets = [] } = {}) {
  const jobs = [];
  let jobSeq = 0;
  return {
    jobs,
    generatedScript: {
      findFirst: async ({ where }) =>
        where.id === script?.id && where.userId === script?.userId ? script : null,
    },
    generationJob: {
      findFirst: async () => null,
      findUnique: async ({ where }) =>
        jobs.find(
          (job) =>
            job.userId === where.userId_idempotencyKey.userId &&
            job.idempotencyKey === where.userId_idempotencyKey.idempotencyKey,
        ) ?? null,
      findMany: async () => jobs.filter((job) => ["QUEUED", "ACTIVE"].includes(job.status)),
      create: async ({ data }) => {
        const job = { id: `media-job-${++jobSeq}`, ...data };
        jobs.push(job);
        return job;
      },
      update: async () => {},
    },
    generatedAsset: {
      findMany: async ({ where }) =>
        assets.filter(
          (asset) =>
            asset.userId === where.userId && asset.generatedScriptId === where.generatedScriptId,
        ),
      findFirst: async ({ where }) =>
        assets.find(
          (asset) =>
            asset.id === where.id &&
            asset.userId === where.userId &&
            asset.generatedScriptId === where.generatedScriptId,
        ) ?? null,
    },
  };
}

test("media service checks script ownership and approval before enqueueing", async () => {
  const queueCalls = [];
  const service = createMediaService({
    database: makeDatabase({ script: null }),
    queue: { add: async (...args) => queueCalls.push(args) },
  });
  await assert.rejects(
    service.prepareForScript("user-b", "script-1", {
      idempotencyKey: "00000000-0000-4000-8000-000000000001",
    }),
    (error) => error.status === 404,
  );
  assert.equal(queueCalls.length, 0);

  const draftService = createMediaService({
    database: makeDatabase({ script: { ...ownedScript, status: "DRAFT" } }),
    queue: { add: async (...args) => queueCalls.push(args) },
  });
  await assert.rejects(
    draftService.prepareForScript("user-a", "script-1", {
      idempotencyKey: "00000000-0000-4000-8000-000000000002",
    }),
    (error) => error.status === 409,
  );
});

test("media service enqueues idempotently and serializes BigInt sizes + content reads", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "shorts-api-media-"));
  try {
    const storage = createLocalAssetStorage({ rootDir: tempRoot });
    await storage.putObject({ key: "proj-1/script-1/subtitles.vtt", body: "WEBVTT\n\n" });
    await storage.putObject({ key: "proj-1/script-1/subtitles.srt", body: "1\n" });

    const database = makeDatabase({
      assets: [
        {
          id: "asset-sub",
          userId: "user-a",
          projectId: "proj-1",
          generatedScriptId: "script-1",
          type: "SUBTITLE",
          status: "READY",
          provider: "deterministic-aligner",
          storageKey: "proj-1/script-1/subtitles.vtt",
          mimeType: "text/vtt; charset=utf-8",
          sizeBytes: 8n,
          metadata: { srtStorageKey: "proj-1/script-1/subtitles.srt" },
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    });
    const queued = [];
    const service = createMediaService({
      database,
      storage,
      queue: { add: async (...args) => queued.push(args) },
    });

    const first = await service.prepareForScript("user-a", "script-1", {
      idempotencyKey: "00000000-0000-4000-8000-000000000010",
    });
    assert.equal(first.reused, false);
    assert.equal(queued[0][0], "media.prepare");

    const second = await service.prepareForScript("user-a", "script-1", {
      idempotencyKey: "00000000-0000-4000-8000-000000000010",
    });
    assert.equal(second.reused, true);
    assert.equal(queued.length, 1);

    const listed = await service.listForScript("user-a", "script-1");
    assert.equal(listed.assets[0].sizeBytes, 8);
    assert.equal(listed.summary.subtitles, 1);

    const srt = await service.getAssetContent("user-a", "script-1", "asset-sub", { format: "srt" });
    assert.equal(srt.buffer.toString("utf8"), "1\n");
    assert.match(srt.mimeType, /x-subrip/u);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("media controller rejects missing Idempotency-Key header", async () => {
  const controller = createMediaController({
    service: { prepareForScript: async () => ({}) },
  });
  let statusCode;
  let body;
  await controller.prepare(
    { params: { scriptId: "script-1" }, body: {}, get: () => undefined, authUserId: "user-a" },
    {
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        body = payload;
      },
    },
  );
  assert.equal(statusCode, 400);
  assert.equal(body.error.code, "INVALID_IDEMPOTENCY_KEY");
});

test("a successful scene replacement clears only that scene's missing shots", async () => {
  const scenes = [
    { id: "scene-1", sceneNumber: 1 },
    { id: "scene-2", sceneNumber: 2 },
  ];
  const database = makeDatabase({ script: { ...ownedScript, scenes } });
  database.generationJob.findMany = async () => [
    { input: { targetSceneId: "scene-1" }, result: { missingShots: [] } },
    {
      input: {},
      result: {
        missingShots: [
          { sceneNumber: 1, shotIndex: 0 },
          { sceneNumber: 2, shotIndex: 0 },
        ],
      },
    },
  ];
  const service = createMediaService({ database });
  const { missingShots } = await service.listForScript("user-a", "script-1");
  assert.deepEqual(missingShots, [{ sceneNumber: 2, shotIndex: 0 }]);
});
