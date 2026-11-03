import test from "node:test";
import assert from "node:assert/strict";
import { createVisualPlanningService } from "../src/services/visualPlanningService.js";
import { createVisualCompositionsController } from "../src/controllers/visualCompositionsController.js";
import { defaultContinuity } from "@shorts/ai-core";

const script = {
  id: "script-owned",
  userId: "user-a",
  projectId: "project-a",
  status: "APPROVED",
  project: { id: "project-a", title: "Doorways", prompt: "How memory works" },
  scenes: [
    {
      id: "scene-a",
      sceneNumber: 1,
      duration: 8,
      narration: "A thought changes.",
      visualDescription: "A person enters a room.",
      mood: "curious",
    },
    {
      id: "scene-b",
      sceneNumber: 2,
      duration: 7,
      narration: "The thought fades.",
      visualDescription: "A thought fades away.",
      mood: "surprising",
    },
  ],
};

function makeDatabase({ ownedScript = script, compositions = [] } = {}) {
  let jobSequence = 0;
  const jobs = [];
  const records = [...compositions];
  return {
    jobs,
    records,
    generatedScript: {
      findFirst: async ({ where }) =>
        where.userId === ownedScript?.userId && where.id === ownedScript?.id ? ownedScript : null,
    },
    visualComposition: {
      findFirst: async ({ where }) =>
        records.find(
          (record) =>
            record.userId === where.userId &&
            record.generatedScriptId === where.generatedScriptId &&
            record.scriptSceneId === where.scriptSceneId,
        ) ?? null,
      findMany: async ({ where }) =>
        records
          .filter(
            (record) =>
              record.userId === where.userId &&
              record.generatedScriptId === where.generatedScriptId,
          )
          .map((record) => ({
            ...record,
            scriptScene: script.scenes.find(({ id }) => id === record.scriptSceneId),
          })),
      update: async ({ where, data }) => {
        const record = records.find(({ scriptSceneId }) => scriptSceneId === where.scriptSceneId);
        Object.assign(record, data);
        return record;
      },
    },
    generationJob: {
      findUnique: async () => null,
      findMany: async () => [],
      create: async ({ data }) => {
        const job = { id: `visual-job-${++jobSequence}`, ...data };
        jobs.push(job);
        return job;
      },
    },
    $transaction: async (callback) =>
      callback({
        generationJob: {
          create: async ({ data }) => {
            const job = { id: `visual-job-${++jobSequence}`, ...data };
            jobs.push(job);
            return job;
          },
          update: async () => {},
        },
        visualComposition: {
          upsert: async ({ where, create, update }) => {
            const index = records.findIndex(
              ({ scriptSceneId }) => scriptSceneId === where.scriptSceneId,
            );
            if (index === -1) records.push({ id: `composition-${records.length + 1}`, ...create });
            else Object.assign(records[index], update);
          },
          updateMany: async () => {},
        },
      }),
  };
}

test("visual planning checks script ownership and approval before enqueue", async () => {
  let queued = 0;
  const database = makeDatabase({ ownedScript: null });
  const service = createVisualPlanningService({
    database,
    queue: {
      add: async () => {
        queued += 1;
      },
    },
  });
  await assert.rejects(
    service.generateForScript("user-b", "script-owned", { idempotencyKey: "key" }),
    (error) => error.status === 404,
  );
  assert.equal(queued, 0);

  const draftDb = makeDatabase({ ownedScript: { ...script, status: "DRAFT" } });
  await assert.rejects(
    createVisualPlanningService({ database: draftDb }).generateForScript("user-a", "script-owned", {
      idempotencyKey: "key",
    }),
    (error) => error.status === 409,
  );
});

test("approved script plans enqueue once and create scene-scoped queued records", async () => {
  const database = makeDatabase();
  const queued = [];
  const service = createVisualPlanningService({
    database,
    queue: { add: async (...args) => queued.push(args) },
  });
  const result = await service.generateForScript("user-a", script.id, {
    visualStyleId: "documentary",
    idempotencyKey: "00000000-0000-4000-8000-000000000010",
  });
  assert.equal(result.reused, false);
  assert.equal(result.job.status, "QUEUED");
  assert.equal(queued[0][0], "visuals.plan");
  assert.deepEqual(queued[0][1], {
    generationJobId: result.job.id,
    userId: "user-a",
    projectId: script.projectId,
    generatedScriptId: script.id,
  });
  assert.deepEqual(
    database.records.map(({ scriptSceneId }) => scriptSceneId),
    ["scene-a", "scene-b"],
  );
  assert.ok(database.records.every(({ status }) => status === "QUEUED"));
});

test("whole-script retry keeps READY scenes intact and queues only missing scenes", async () => {
  const readyComposition = {
    userId: "user-a",
    generatedScriptId: script.id,
    scriptSceneId: "scene-a",
    generationJobId: "failed-job",
    status: "READY",
    composition: { sceneId: "scene-a" },
  };
  const database = makeDatabase({ compositions: [readyComposition] });
  const queued = [];
  const service = createVisualPlanningService({
    database,
    queue: { add: async (...args) => queued.push(args) },
  });
  await service.generateForScript("user-a", script.id, {
    visualStyleId: "documentary",
    idempotencyKey: "00000000-0000-4000-8000-000000000013",
  });

  assert.equal(
    database.records.find(({ scriptSceneId }) => scriptSceneId === "scene-a").status,
    "READY",
  );
  assert.equal(
    database.records.find(({ scriptSceneId }) => scriptSceneId === "scene-b").status,
    "QUEUED",
  );
  assert.equal(queued[0][2].attempts, 6);
  assert.deepEqual(queued[0][2].backoff, { type: "exponential", delay: 15_000 });
});

test("scene regeneration is isolated to an owned scene and retains its visual style", async () => {
  const database = makeDatabase({
    compositions: [
      {
        userId: "user-a",
        generatedScriptId: script.id,
        scriptSceneId: "scene-b",
        composition: { visualStyleId: "documentary" },
      },
    ],
  });
  const queued = [];
  const service = createVisualPlanningService({
    database,
    queue: { add: async (...args) => queued.push(args) },
  });
  const result = await service.regenerateScene("user-a", script.id, "scene-b", {
    idempotencyKey: "00000000-0000-4000-8000-000000000011",
  });
  assert.equal(result.reused, false);
  assert.equal(queued[0][1].targetSceneId, "scene-b");
  assert.equal(queued[0][1].generatedScriptId, script.id);
  assert.deepEqual(
    database.records.map(({ scriptSceneId }) => scriptSceneId),
    ["scene-b"],
  );
  await assert.rejects(
    service.regenerateScene("user-a", script.id, "foreign-scene", {
      idempotencyKey: "00000000-0000-4000-8000-000000000012",
    }),
    (error) => error.status === 404,
  );
});

test("composition validation requires matching scene and rejects unsupported style IDs", async () => {
  const database = makeDatabase();
  const service = createVisualPlanningService({ database });
  const composition = {
    sceneId: "scene-a",
    schemaVersion: "1.0",
    duration: 8,
    aspectRatio: "9:16",
    templateId: "IconAnimation",
    templateConfig: { iconName: "brain" },
    background: { type: "solid", color: "#FFF8E8" },
    elements: [
      {
        id: "brain",
        type: "icon",
        iconName: "brain",
        position: { x: 50, y: 50 },
        dimensions: { width: 20, height: 20 },
        style: { color: "#5568E8", size: 48, strokeWidth: 2 },
        animation: { type: "pop", durationMs: 400 },
        zIndex: 1,
      },
    ],
    animation: {
      entry: { type: "fade", durationMs: 400 },
      exit: { type: "fade", durationMs: 300 },
    },
    camera: {
      movement: "static",
      start: { x: 50, y: 50, scale: 1 },
      end: { x: 50, y: 50, scale: 1 },
      durationMs: 8_000,
    },
    transition: { type: "cut", durationMs: 0 },
    selectionRationale: "A brain icon clarifies the abstract memory concept.",
    visualStyleId: "colorful-educational",
    visualContinuity: defaultContinuity("colorful-educational"),
  };
  assert.equal(
    (await service.validateForScene("user-a", script.id, "scene-a", composition)).sceneId,
    "scene-a",
  );
  await assert.rejects(
    service.validateForScene("user-a", script.id, "scene-a", {
      ...composition,
      visualStyleId: "invented",
    }),
  );
  await assert.rejects(
    service.validateForScene("user-b", script.id, "scene-a", composition),
    (error) => error.status === 404,
  );
});

test("retrieval validates stored composition JSON before returning it", async () => {
  const invalid = {
    userId: "user-a",
    generatedScriptId: script.id,
    scriptSceneId: "scene-a",
    schemaVersion: "1.0",
    templateId: "UnknownTemplate",
    status: "READY",
    composition: { templateId: "UnknownTemplate" },
  };
  const service = createVisualPlanningService({
    database: makeDatabase({ compositions: [invalid] }),
  });
  await assert.rejects(
    service.listForScript("user-a", script.id),
    (error) => error.status === 500 && error.code === "COMPOSITION_DATA_INVALID",
  );
});

test("visual planning controller returns validation errors before queueing malformed requests", async () => {
  let serviceCalled = false;
  const controller = createVisualCompositionsController({
    service: {
      async generateForScript() {
        serviceCalled = true;
      },
    },
  });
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
  await controller.generate(
    {
      params: { scriptId: "script-a" },
      body: { unsupported: true },
      authUserId: "user-a",
      get: () => "not-a-uuid",
    },
    response,
  );
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.error.code, "VALIDATION_ERROR");
  assert.equal(serviceCalled, false);
});
