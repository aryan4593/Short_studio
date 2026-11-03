import test from "node:test";
import assert from "node:assert/strict";
import { defaultContinuity } from "@shorts/ai-core";
import { createVisualPlanningProcessor } from "../src/processors/visualPlanningProcessor.js";

function composition(sceneId, duration) {
  return {
    sceneId,
    schemaVersion: "1.0",
    duration,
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
      durationMs: duration * 1_000,
    },
    transition: { type: "cut", durationMs: 0 },
    selectionRationale: "Intentional repeated icon sequence keeps the recurring brain motif clear.",
  };
}

test("worker resumes a whole-script job at unfinished scenes without overwriting READY scenes", async () => {
  const continuity = defaultContinuity("documentary");
  const existing = [
    {
      userId: "user-a",
      generatedScriptId: "script-a",
      scriptSceneId: "scene-a",
      generationJobId: "previous-job",
      status: "READY",
      composition: {
        ...composition("scene-a", 8),
        visualStyleId: "documentary",
        visualContinuity: continuity,
      },
    },
  ];
  const saved = [...existing];
  const persisted = [];
  const updates = [];
  let suppliedInput;
  const script = {
    id: "script-a",
    projectId: "project-a",
    title: "Doorway effect",
    narration: "A person walks into a room and forgets.",
    project: { id: "project-a", prompt: "How memory works" },
    scenes: [
      {
        id: "scene-a",
        narration: "The person approaches.",
        visualDescription: "A doorway in a house.",
        mood: "curious",
        duration: 8,
      },
      {
        id: "scene-b",
        narration: "The thought fades.",
        visualDescription: "A thought fades away.",
        mood: "surprising",
        duration: 7,
      },
    ],
  };
  const database = {
    generationJob: {
      findFirst: async () => ({
        id: "job-b",
        userId: "user-a",
        projectId: "project-a",
        input: { visualStyleId: "documentary" },
        status: "QUEUED",
        startedAt: null,
      }),
      update: async ({ data }) => updates.push(data),
    },
    generatedScript: { findFirst: async () => ({ ...script, status: "APPROVED" }) },
    visualComposition: {
      findMany: async () => existing,
      updateMany: async ({ where, data }) => {
        for (const record of saved)
          if (where.scriptSceneId.in.includes(record.scriptSceneId)) Object.assign(record, data);
      },
    },
    $transaction: async (callback) =>
      callback({
        visualComposition: {
          upsert: async ({ where, create, update }) => {
            const index = saved.findIndex(
              ({ scriptSceneId }) => scriptSceneId === where.scriptSceneId,
            );
            const record = index === -1 ? { ...create } : Object.assign(saved[index], update);
            if (index === -1) saved.push(record);
            persisted.push(record);
          },
        },
        generationJob: { update: async ({ data }) => updates.push(data) },
      }),
  };
  const processor = createVisualPlanningProcessor({
    database,
    providerFactory: () => ({
      name: "mock",
      async generateStructuredOutput({ context }) {
        suppliedInput = context;
        return {
          visualStyleId: "documentary",
          visualContinuity: continuity,
          compositions: [composition("scene-b", 7)],
        };
      },
    }),
    log: { info() {} },
  });
  const progress = [];
  const result = await processor({
    data: {
      generationJobId: "job-b",
      userId: "user-a",
      projectId: "project-a",
      generatedScriptId: "script-a",
    },
    updateProgress: async (value) => progress.push(value),
  });
  assert.deepEqual(result.sceneIds, ["scene-a", "scene-b"]);
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].scriptSceneId, "scene-b");
  assert.equal(saved.length, 2);
  assert.equal(saved[0].generationJobId, "previous-job");
  assert.equal(saved[1].status, "READY");
  assert.equal(suppliedInput.targetSceneId, "scene-b");
  assert.equal(suppliedInput.continuity.visualStyleId, "documentary");
  assert.equal(updates.at(-1).status, "COMPLETED");
  assert.deepEqual(progress, [10, 25, 75, 100]);
});

test("worker keeps retryable failures active until BullMQ exhausts attempts", async () => {
  const jobUpdates = [];
  const compositionUpdates = [];
  const script = {
    id: "script-retry",
    projectId: "project-retry",
    title: "Test",
    originalPrompt: "A topic",
    narration: "A sentence.",
    project: { id: "project-retry", prompt: "A topic" },
    scenes: [
      {
        id: "scene-retry",
        narration: "A sentence.",
        visualDescription: "A simple scene.",
        mood: "calm",
        duration: 8,
      },
    ],
  };
  const database = {
    generationJob: {
      findFirst: async () => ({
        id: "job-retry",
        userId: "user-retry",
        projectId: "project-retry",
        input: { visualStyleId: "documentary" },
        status: "ACTIVE",
        startedAt: new Date(),
      }),
      update: async ({ data }) => jobUpdates.push(data),
    },
    generatedScript: { findFirst: async () => ({ ...script, status: "APPROVED" }) },
    visualComposition: {
      findMany: async () => [],
      updateMany: async ({ data }) => compositionUpdates.push(data),
    },
    $transaction: async (callback) =>
      callback({
        generationJob: { update: async ({ data }) => jobUpdates.push(data) },
        visualComposition: { updateMany: async ({ data }) => compositionUpdates.push(data) },
      }),
  };
  const processor = createVisualPlanningProcessor({
    database,
    providerFactory: () => ({
      async generateStructuredOutput() {
        throw Object.assign(new Error("All configured providers returned HTTP 503."), {
          code: "LLM_PROVIDER_CHAIN_FAILED",
          status: 503,
        });
      },
    }),
    log: { info() {} },
  });
  await assert.rejects(
    processor({
      data: {
        generationJobId: "job-retry",
        userId: "user-retry",
        projectId: "project-retry",
        generatedScriptId: "script-retry",
      },
      opts: { attempts: 3 },
      attemptsMade: 0,
      updateProgress: async () => {},
    }),
    /HTTP 503/u,
  );
  assert.equal(jobUpdates.at(-1).status, "ACTIVE");
  assert.equal(jobUpdates.at(-1).finishedAt, null);
  assert.deepEqual(compositionUpdates.at(-1), { status: "GENERATING", generationError: null });
});

test("worker stops retrying when a provider reports exhausted free daily quota", async () => {
  const jobUpdates = [];
  const database = {
    generationJob: {
      findFirst: async () => ({
        id: "job-quota",
        userId: "user-quota",
        projectId: "project-quota",
        input: { visualStyleId: "documentary" },
        status: "ACTIVE",
        startedAt: new Date(),
      }),
      update: async ({ data }) => jobUpdates.push(data),
    },
    generatedScript: {
      findFirst: async () => ({
        id: "script-quota",
        projectId: "project-quota",
        status: "APPROVED",
        title: "Quota test",
        originalPrompt: "A topic",
        narration: "A sentence.",
        project: { id: "project-quota", prompt: "A topic" },
        scenes: [
          {
            id: "scene-quota",
            narration: "A sentence.",
            visualDescription: "A simple scene.",
            mood: "calm",
            duration: 8,
          },
        ],
      }),
    },
    visualComposition: {
      findMany: async () => [],
      updateMany: async () => {},
    },
    $transaction: async (callback) =>
      callback({
        generationJob: { update: async ({ data }) => jobUpdates.push(data) },
        visualComposition: { updateMany: async () => {} },
      }),
  };
  const processor = createVisualPlanningProcessor({
    database,
    providerFactory: () => ({
      async generateStructuredOutput() {
        throw Object.assign(
          new Error(
            "All configured providers failed. Gemini quota exceeded for generate_content_free_tier_requests; requests per day limit exceeded.",
          ),
          { code: "LLM_PROVIDER_CHAIN_FAILED", status: 429 },
        );
      },
    }),
    log: { info() {} },
  });

  await assert.rejects(
    processor({
      data: {
        generationJobId: "job-quota",
        userId: "user-quota",
        projectId: "project-quota",
        generatedScriptId: "script-quota",
      },
      opts: { attempts: 6 },
      attemptsMade: 0,
      updateProgress: async () => {},
    }),
    /requests per day limit exceeded/u,
  );
  assert.equal(jobUpdates.at(-1).status, "FAILED");
  assert.ok(jobUpdates.at(-1).finishedAt instanceof Date);
});
