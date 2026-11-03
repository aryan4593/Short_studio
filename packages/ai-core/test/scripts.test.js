import test from "node:test";
import assert from "node:assert/strict";
import {
  generateScript,
  optimizeScriptPrompt,
  scriptGenerationRequestSchema,
  validateScriptQuality,
} from "../src/index.js";
import { MockLLMProvider } from "@shorts/ai-providers";
import { LLMResponseError } from "@shorts/ai-providers";

const request = {
  projectId: "project_test",
  topic: "Five surprising facts about black holes",
  config: {
    targetDuration: 30,
    language: "English",
    category: "Science",
    targetAudience: "Curious adults",
    tone: "Educational",
    style: "Facts",
    sceneCount: 5,
    includeCallToAction: true,
  },
};

test("prompt optimizer builds a deterministic brief and timed scene arc from the request", () => {
  const optimized = optimizeScriptPrompt(request, 145);
  assert.equal(optimized.version, "shorts-script-v1");
  assert.equal(optimized.objective.includes(request.topic), true);
  assert.equal(optimized.audience, request.config.targetAudience);
  assert.equal(optimized.sceneArc.length, request.config.sceneCount);
  assert.equal(
    optimized.outputTargets.secondsPerScene.reduce((sum, n) => sum + n, 0),
    30,
  );
  assert.equal(optimized.outputTargets.includeCallToAction, true);
});

test("script workflow sends the optimized brief to the selected provider", async () => {
  const valid = await generateScript({ provider: new MockLLMProvider(), request });
  let capturedPrompt = "";
  await generateScript({
    provider: {
      async generateStructuredOutput(input) {
        capturedPrompt = input.userPrompt;
        return valid.script;
      },
    },
    request,
  });
  assert.match(capturedPrompt, /Optimized creative brief/);
  assert.match(capturedPrompt, /Open with a concrete hook/);
  assert.match(capturedPrompt, /secondsPerScene/);
});

test("script request schema rejects unsupported duration and unknown options", () => {
  assert.equal(scriptGenerationRequestSchema.safeParse(request).success, true);
  assert.equal(
    scriptGenerationRequestSchema.safeParse({
      ...request,
      config: { ...request.config, targetDuration: 40 },
    }).success,
    false,
  );
  assert.equal(scriptGenerationRequestSchema.safeParse({ ...request, extra: true }).success, false);
});

test("mock provider generates test-labeled, structured output matching requested timing", async () => {
  const provider = new MockLLMProvider();
  const result = await generateScript({ provider, request, wordsPerMinute: 145 });
  assert.match(result.script.title, /^TEST OUTPUT:/);
  assert.equal(result.script.scenes.length, 5);
  assert.equal(result.quality.sceneDurationSeconds, 30);
  assert.ok(result.quality.estimatedDurationSeconds >= 20);
  assert.deepEqual(await provider.healthCheck(), {
    ok: true,
    provider: "mock",
    model: "deterministic-test-provider",
  });
});

test("workflow normalizes model hashtags and scene timing before enforcing the output schema", async () => {
  const valid = await generateScript({ provider: new MockLLMProvider(), request });
  const provider = {
    async generateStructuredOutput() {
      return {
        ...valid.script,
        scenes: valid.script.scenes.map((scene) => ({ ...scene, duration: 8 })),
        hashtags: ["AI!", "#Space Science", "#AI", "###", "#OpenAI_2026"],
      };
    },
  };
  const result = await generateScript({ provider, request });
  assert.deepEqual(result.script.hashtags, ["#AI", "#Space_Science", "#OpenAI_2026"]);
  assert.deepEqual(
    result.script.scenes.map((scene) => scene.duration),
    [6, 6, 6, 6, 6],
  );
});

test("workflow fills omitted CTA, description, and hashtags before strict validation", async () => {
  const valid = await generateScript({ provider: new MockLLMProvider(), request });
  const incomplete = { ...valid.script };
  delete incomplete.callToAction;
  delete incomplete.description;
  delete incomplete.hashtags;
  const result = await generateScript({
    provider: {
      async generateStructuredOutput() {
        return incomplete;
      },
    },
    request,
  });

  assert.equal(result.script.callToAction, "Follow for more videos like this.");
  assert.equal(result.script.description, valid.script.hook);
  assert.ok(result.script.hashtags.length > 0);
  assert.ok(result.script.hashtags.every((tag) => /^#[\p{L}\p{N}_]+$/u.test(tag)));
});

test("workflow leaves the CTA empty when disabled and uses the requested preference when enabled", async () => {
  const valid = await generateScript({ provider: new MockLLMProvider(), request });
  const withoutCta = { ...valid.script };
  delete withoutCta.callToAction;
  const noCtaResult = await generateScript({
    provider: {
      async generateStructuredOutput() {
        return withoutCta;
      },
    },
    request: { ...request, config: { ...request.config, includeCallToAction: false } },
  });
  assert.equal(noCtaResult.script.callToAction, "");

  const preferredResult = await generateScript({
    provider: {
      async generateStructuredOutput() {
        return withoutCta;
      },
    },
    request: {
      ...request,
      config: { ...request.config, callToActionPreference: "Save this for later" },
    },
  });
  assert.equal(preferredResult.script.callToAction, "Save this for later");
});

test("workflow allows one structured-output correction and no more", async () => {
  const valid = await generateScript({ provider: new MockLLMProvider(), request });
  let calls = 0;
  const provider = {
    async generateStructuredOutput() {
      calls += 1;
      return calls === 1 ? { title: "bad" } : valid.script;
    },
  };
  const result = await generateScript({ provider, request });
  assert.equal(result.script.title, valid.script.title);
  assert.equal(calls, 2);

  calls = 0;
  await assert.rejects(
    generateScript({
      provider: {
        async generateStructuredOutput() {
          calls += 1;
          return {};
        },
      },
      request,
    }),
    /one correction attempt/,
  );
  assert.equal(calls, 2);
});

test("invalid JSON parsing receives the same single correction opportunity", async () => {
  const valid = await generateScript({ provider: new MockLLMProvider(), request });
  let calls = 0;
  const result = await generateScript({
    provider: {
      async generateStructuredOutput({ userPrompt }) {
        calls += 1;
        if (calls === 1) throw new LLMResponseError("invalid JSON", "{not-json");
        assert.match(userPrompt, /single correction attempt/);
        return valid.script;
      },
    },
    request,
  });
  assert.equal(result.script.title, valid.script.title);
  assert.equal(calls, 2);
});

test("duration and narration timing checks reject incorrect output", async () => {
  const { script } = await generateScript({ provider: new MockLLMProvider(), request });
  assert.throws(
    () => validateScriptQuality({ ...script, totalDuration: 45 }, request.config),
    /totalDuration/,
  );
  assert.throws(
    () => validateScriptQuality({ ...script, scenes: script.scenes.slice(1) }, request.config),
    /Scene durations|scenes/,
  );
  assert.throws(
    () => validateScriptQuality({ ...script, narration: "Way too short." }, request.config),
    /Narration is about/,
  );
});
