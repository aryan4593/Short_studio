import test from "node:test";
import assert from "node:assert/strict";
import { MockLLMProvider } from "@shorts/ai-providers";
import { createScriptGenerationProcessor } from "../src/processors/scriptGenerationProcessor.js";

const input = {
  kind: "script-generation",
  topic: "Why Saturn has rings",
  config: {
    targetDuration: 30,
    language: "English",
    category: "Science",
    targetAudience: "Curious viewers",
    tone: "Educational",
    style: "Facts",
    sceneCount: 5,
    includeCallToAction: true,
  },
};

test("script processor invokes the selected LLM, persists the script/scenes, and completes the existing job", async () => {
  const updates = [];
  let persisted;
  let providerCalls = 0;
  const database = {
    generationJob: {
      findFirst: async () => ({
        id: "job-1",
        userId: "user-1",
        projectId: "project-1",
        input,
        status: "QUEUED",
        startedAt: null,
      }),
      update: async ({ data }) => {
        updates.push(data);
        return {};
      },
    },
    generatedScript: { findUnique: async () => null },
    $transaction: async (callback) =>
      callback({
        generatedScript: {
          create: async ({ data }) => {
            persisted = data;
            return { id: "script-1" };
          },
        },
        generationJob: {
          update: async ({ data }) => {
            updates.push(data);
            return {};
          },
        },
      }),
  };
  const progress = [];
  const processor = createScriptGenerationProcessor({
    database,
    providerFactory: () => {
      providerCalls += 1;
      return new MockLLMProvider();
    },
    wordsPerMinute: 145,
    log: { info() {} },
  });
  const result = await processor({
    data: { generationJobId: "job-1", userId: "user-1", projectId: "project-1" },
    updateProgress: async (value) => progress.push(value),
  });

  assert.deepEqual(result, { scriptId: "script-1" });
  assert.equal(providerCalls, 1);
  assert.equal(persisted.generationJobId, "job-1");
  assert.equal(persisted.provider, "mock");
  assert.equal(persisted.scenes.create.length, 5);
  assert.equal(updates.at(-1).status, "COMPLETED");
  assert.deepEqual(progress, [10, 25, 75, 100]);
});

test("a resumed random job reuses its saved prompt without drawing another idea", async () => {
  const saved = {
    kind: "video-idea",
    topic: "Glowing water",
    prompt: "Explain why ocean waves can glow at night.",
  };
  const processor = createScriptGenerationProcessor({
    database: {
      generationJob: {
        findFirst: async () => ({
          id: "job-1",
          input: { random: true, preferences: "", config: input.config },
          result: saved,
        }),
        update: async () => ({}),
      },
      generatedScript: { findUnique: async () => null },
      $transaction: async (fn) =>
        fn({
          generatedScript: {
            create: async ({ data }) => {
              assert.equal(data.originalPrompt, saved.prompt);
              return { id: "script-1" };
            },
          },
          generationJob: { update: async () => ({}) },
        }),
    },
    providerFactory: () => new MockLLMProvider(),
    log: { info() {} },
  });
  await processor({
    data: { generationJobId: "job-1", userId: "user-1", projectId: "project-1" },
    updateProgress: async () => {},
  });
});

test("processor returns an already saved script on a repeated delivery", async () => {
  let providerCreated = false;
  const updates = [];
  const processor = createScriptGenerationProcessor({
    database: {
      generationJob: {
        findFirst: async () => ({
          id: "job-1",
          userId: "user-1",
          projectId: "project-1",
          input,
          status: "COMPLETED",
          startedAt: new Date(),
        }),
        update: async ({ data }) => updates.push(data),
      },
      generatedScript: { findUnique: async () => ({ id: "existing-script" }) },
    },
    providerFactory: () => {
      providerCreated = true;
      return new MockLLMProvider();
    },
    log: { info() {} },
  });
  const result = await processor({
    data: { generationJobId: "job-1", userId: "user-1", projectId: "project-1" },
    updateProgress: async () => {},
  });
  assert.deepEqual(result, { scriptId: "existing-script" });
  assert.equal(providerCreated, false);
  assert.equal(updates[0].status, "COMPLETED");
});
