import test from "node:test";
import assert from "node:assert/strict";
import { createRequireUser } from "../src/middleware/requireUser.js";
import { createScriptService } from "../src/services/scriptService.js";
import { generateScript } from "@shorts/ai-core";
import { MockLLMProvider } from "@shorts/ai-providers";

const scriptRequest = {
  projectId: "project_owned",
  topic: "How stars form in a nebula",
  config: {
    targetDuration: 30,
    language: "English",
    category: "Science",
    targetAudience: "General audience",
    tone: "Educational",
    style: "Explainer",
    sceneCount: 5,
    includeCallToAction: true,
  },
};

test("authentication middleware assigns local identity and rejects missing Clerk sessions", () => {
  const request = {};
  let continued = false;
  createRequireUser({ authMode: "development" })(request, {}, () => {
    continued = true;
  });
  assert.equal(request.authUserId, "local_dev_user");
  assert.equal(continued, true);

  const response = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  createRequireUser({
    authMode: "clerk",
    getAuthFn: () => ({ isAuthenticated: false, userId: null }),
  })({}, response, () => assert.fail("unauthenticated request continued"));
  assert.equal(response.statusCode, 401);
  assert.equal(response.body.error.code, "UNAUTHENTICATED");
});

test("script generation checks project ownership before creating or enqueuing a job", async () => {
  let enqueued = false;
  const service = createScriptService({
    database: {
      generationJob: { findUnique: async () => null },
      project: { findFirst: async () => null },
    },
    queue: {
      add: async () => {
        enqueued = true;
      },
    },
  });
  await assert.rejects(
    service.generate({
      userId: "other-user",
      request: scriptRequest,
      idempotencyKey: "00000000-0000-4000-8000-000000000001",
    }),
    (error) => error.status === 404,
  );
  assert.equal(enqueued, false);
});

test("script job creation is queued and repeated idempotency keys reuse the job", async () => {
  const queued = [];
  let createdJob;
  const database = {
    generationJob: {
      findUnique: async () => createdJob ?? null,
      create: async ({ data }) => {
        createdJob = {
          id: "job_owned",
          projectId: data.projectId,
          userId: data.userId,
          input: data.input,
          status: data.status,
          currentStage: data.currentStage,
          progress: data.progress,
        };
        return createdJob;
      },
    },
    project: {
      findFirst: async ({ where }) => (where.userId === "user-a" ? { id: where.id } : null),
    },
  };
  const service = createScriptService({
    database,
    queue: { add: async (...args) => queued.push(args) },
  });
  const key = "00000000-0000-4000-8000-000000000002";
  const first = await service.generate({
    userId: "user-a",
    request: scriptRequest,
    idempotencyKey: key,
  });
  assert.equal(first.job.id, "job_owned");
  assert.equal(first.reused, false);
  assert.equal(queued[0][0], "scripts.generate");
  assert.deepEqual(queued[0][1], {
    generationJobId: "job_owned",
    userId: "user-a",
    projectId: "project_owned",
  });

  const second = await service.generate({
    userId: "user-a",
    request: scriptRequest,
    idempotencyKey: key,
  });
  assert.equal(second.reused, true);
  assert.equal(queued.length, 2);

  await assert.rejects(
    service.generate({
      userId: "user-a",
      request: { ...scriptRequest, topic: "A changed topic for this same key" },
      idempotencyKey: key,
    }),
    (error) => error.status === 409,
  );
});

test("script reads are owner-scoped and missing/foreign scripts are not disclosed", async () => {
  let where;
  const service = createScriptService({
    database: {
      generatedScript: {
        findFirst: async (args) => {
          where = args.where;
          return null;
        },
      },
    },
    queue: {},
  });
  await assert.rejects(service.getById("user-b", "script-secret"), (error) => error.status === 404);
  assert.deepEqual(where, { id: "script-secret", userId: "user-b" });
});

test("draft scripts can be edited and approved scripts become read-only", async () => {
  const generated = await generateScript({
    provider: new MockLLMProvider(),
    request: scriptRequest,
  });
  let record = {
    id: "script-editable",
    userId: "user-a",
    projectId: scriptRequest.projectId,
    generationJobId: "job-script-editable",
    originalPrompt: scriptRequest.topic,
    configuration: scriptRequest.config,
    provider: "mock",
    modelName: "deterministic-test-provider",
    status: "DRAFT",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...generated.script,
  };
  const database = {
    generatedScript: {
      findFirst: async ({ where }) =>
        where.userId === record.userId && where.id === record.id ? record : null,
      update: async ({ data }) => {
        record = { ...record, ...data, updatedAt: new Date() };
        return record;
      },
    },
    $transaction: async (callback) =>
      callback({
        generatedScript: {
          updateMany: async ({ data, where }) => {
            assert.equal(where.userId, record.userId);
            assert.equal(where.status, "DRAFT");
            record = { ...record, ...data, updatedAt: new Date() };
            return { count: 1 };
          },
        },
        scriptScene: {
          deleteMany: async () => {
            record.scenes = [];
          },
          createMany: async ({ data }) => {
            record.scenes = data.map(({ generatedScriptId: _, ...scene }) => scene);
          },
        },
      }),
  };
  const service = createScriptService({ database, queue: {} });
  const updated = await service.update("user-a", record.id, { title: "A revised script title" });
  assert.equal(updated.title, "A revised script title");
  assert.equal(updated.scenes.length, 5);
  const approved = await service.approve("user-a", record.id);
  assert.equal(approved.status, "APPROVED");
  await assert.rejects(
    service.update("user-a", record.id, { title: "Another edit" }),
    (error) => error.status === 409,
  );
});
