import test from "node:test";
import assert from "node:assert/strict";
import {
  createTemplateRegistry,
  defaultContinuity,
  generateVisualPlan,
  visualCompositionSchema,
  visualElementSchema,
  visualTemplateRegistry,
} from "../src/index.js";
import { GeminiProvider } from "@shorts/ai-providers";
import { z } from "zod";
import { visualPlanResponseSchema } from "../src/visual/compositionSchema.js";

function makeComposition(sceneId, overrides = {}) {
  return {
    sceneId,
    schemaVersion: "1.0",
    duration: 8,
    aspectRatio: "9:16",
    templateId: "IconAnimation",
    templateConfig: { iconName: "brain", label: "Memory" },
    background: { type: "solid", color: "#FFF8E8" },
    elements: [
      {
        id: "brain",
        type: "icon",
        iconName: "brain",
        label: "Memory",
        position: { x: 50, y: 45 },
        dimensions: { width: 24, height: 18 },
        style: { color: "#5568E8", size: 64, strokeWidth: 2 },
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
    selectionRationale: "A simple brain icon makes this memory concept immediately clear.",
    ...overrides,
  };
}

function makeInput() {
  return {
    projectTopic: "How human memory works",
    scriptTitle: "Why a doorway can make you forget",
    narration: "A doorway can change the context your brain uses to hold a thought.",
    visualStyleId: "colorful-educational",
    scenes: [
      {
        sceneId: "scene-1",
        narration: "Your brain notices a new room.",
        visualDescription: "A person steps through a doorway.",
        mood: "curious",
        duration: 8,
      },
      {
        sceneId: "scene-2",
        narration: "The old task can slip away.",
        visualDescription: "A thought fades as the room changes.",
        mood: "surprising",
        duration: 7,
      },
    ],
  };
}

test("composition schema accepts registered strict compositions and rejects unsupported properties", () => {
  const value = {
    ...makeComposition("scene-1"),
    visualStyleId: "colorful-educational",
    visualContinuity: defaultContinuity("colorful-educational"),
  };
  assert.equal(visualCompositionSchema.safeParse(value).success, true);
  assert.equal(visualCompositionSchema.safeParse({ ...value, surprise: true }).success, false);
  assert.equal(
    visualCompositionSchema.safeParse({ ...value, templateId: "InventedTemplate" }).success,
    false,
  );
  assert.equal(
    visualCompositionSchema.safeParse({
      ...value,
      templateConfig: { iconName: "brain", executable: "alert(1)" },
    }).success,
    false,
  );
});

test("visual element schema rejects unknown element and animation types", () => {
  const element = makeComposition("scene-1").elements[0];
  assert.equal(
    visualElementSchema.safeParse({ ...element, type: "webview", html: "<script/>" }).success,
    false,
  );
  assert.equal(
    visualElementSchema.safeParse({ ...element, animation: { type: "run-code", source: "x" } })
      .success,
    false,
  );
});

test("template lookup validates configuration and allows new logical categories", () => {
  assert.equal(visualTemplateRegistry.get("MapAnimation").category, "geography");
  assert.equal(visualTemplateRegistry.get("DeviceMockup").category, "devices");
  assert.equal(
    visualTemplateRegistry
      .get("NumberCounter")
      .configurationSchema.safeParse({ value: 5, label: "five" }).success,
    true,
  );
  assert.equal(
    visualTemplateRegistry
      .get("NumberCounter")
      .configurationSchema.safeParse({ label: "missing number" }).success,
    false,
  );
  const registry = createTemplateRegistry([]);
  registry.register({
    id: "NatureMoment",
    category: "nature",
    description: "A focused natural subject illustration.",
    elementTypes: ["image", "text"],
    requiredConfig: ["title"],
    optionalConfig: [],
    defaultAnimation: { type: "fade", durationMs: 500 },
    configurationSchema: visualTemplateRegistry.get("TitleReveal").configurationSchema,
  });
  assert.deepEqual(registry.categories(), ["nature"]);
  assert.equal(registry.get("NatureMoment").id, "NatureMoment");
});

test("visual planner creates one validated composition per scene with continuity metadata", async () => {
  let calls = 0;
  const provider = {
    async generateStructuredOutput({ jsonSchema, userPrompt }) {
      calls += 1;
      assert.equal(jsonSchema, undefined);
      assert.match(userPrompt, /supportedAnimationTypes/u);
      return {
        visualStyleId: "colorful-educational",
        visualContinuity: defaultContinuity("colorful-educational"),
        compositions: [
          makeComposition("scene-1"),
          makeComposition("scene-2", {
            duration: 7,
            templateId: "KineticText",
            templateConfig: { text: "A new room" },
            elements: [
              {
                id: "phrase",
                type: "text",
                content: "A new room",
                position: { x: 50, y: 45 },
                dimensions: { width: 80, height: 18 },
                style: { color: "#202438", fontRole: "display", size: "xl", weight: "bold" },
                animation: { type: "typewriter", durationMs: 700 },
                zIndex: 1,
              },
            ],
          }),
        ],
      };
    },
  };
  const plan = await generateVisualPlan({ provider, input: makeInput() });
  assert.equal(calls, 1);
  assert.deepEqual(
    plan.compositions.map(({ sceneId }) => sceneId),
    ["scene-1", "scene-2"],
  );
  assert.equal(plan.compositions[0].visualContinuity.visualStyleId, "colorful-educational");
  assert.match(plan.compositions[0].selectionRationale, /brain icon/);
});

test("visual planner drops decorative elements unsupported by the selected template", async () => {
  const input = makeInput();
  const textElement = {
    id: "headline",
    type: "text",
    content: "A new room",
    position: { x: 50, y: 45 },
    dimensions: { width: 80, height: 18 },
    style: { color: "#202438", fontRole: "display", size: "xl", weight: "bold" },
    animation: { type: "typewriter", durationMs: 700 },
    zIndex: 1,
  };
  const provider = {
    async generateStructuredOutput() {
      return {
        visualStyleId: "colorful-educational",
        visualContinuity: defaultContinuity("colorful-educational"),
        compositions: [
          makeComposition("scene-1"),
          makeComposition("scene-2", {
            duration: 7,
            templateId: "KineticText",
            templateConfig: { text: "A new room" },
            elements: [textElement, makeComposition("unused-scene").elements[0]],
          }),
        ],
      };
    },
  };

  const plan = await generateVisualPlan({ provider, input });
  assert.deepEqual(
    plan.compositions[1].elements.map(({ type }) => type),
    ["text"],
  );
  assert.equal(visualCompositionSchema.safeParse(plan.compositions[1]).success, true);
});

test("visual planner repairs repetitive provider output once and reports invalid output", async () => {
  let calls = 0;
  const input = makeInput();
  const provider = {
    async generateStructuredOutput() {
      calls += 1;
      if (calls === 1) {
        return {
          visualStyleId: "colorful-educational",
          visualContinuity: defaultContinuity("colorful-educational"),
          compositions: [
            makeComposition("scene-1", { duration: 8 }),
            makeComposition("scene-2", { duration: 7 }),
          ],
        };
      }
      return {
        visualStyleId: "colorful-educational",
        visualContinuity: defaultContinuity("colorful-educational"),
        compositions: [
          makeComposition("scene-1", { duration: 8 }),
          makeComposition("scene-2", {
            duration: 7,
            templateId: "KineticText",
            templateConfig: { text: "The thought fades" },
            elements: [
              {
                id: "phrase",
                type: "text",
                content: "The thought fades",
                position: { x: 50, y: 45 },
                dimensions: { width: 80, height: 18 },
                style: {
                  color: "#202438",
                  fontRole: "display",
                  size: "xl",
                  weight: "bold",
                },
                animation: { type: "typewriter", durationMs: 700 },
                zIndex: 1,
              },
            ],
          }),
        ],
      };
    },
  };
  const plan = await generateVisualPlan({ provider, input });
  assert.equal(calls, 2);
  assert.equal(plan.compositions.length, 2);

  await assert.rejects(
    generateVisualPlan({
      provider: {
        async generateStructuredOutput() {
          return { invalid: true };
        },
      },
      input,
    }),
    /remained invalid after one correction attempt/u,
  );
});

test("Gemini JSON schema conversion preserves composition union variants", async () => {
  let schema;
  const provider = new GeminiProvider({
    apiKey: "mock-key",
    model: "mock-model",
    fetchFn: async (_url, options) => {
      schema = JSON.parse(options.body).generationConfig.responseSchema;
      return Response.json({ candidates: [{ content: { parts: [{ text: "{}" }] } }] });
    },
  });
  await provider.generateStructuredOutput({
    userPrompt: "return JSON",
    jsonSchema: z.toJSONSchema(visualPlanResponseSchema),
  });
  const serialized = JSON.stringify(schema);
  assert.match(serialized, /"anyOf"/u);
  assert.doesNotMatch(serialized, /"oneOf"/u);
  assert.match(serialized, /"sceneId"/u);
  assert.match(serialized, /"elements"/u);
});
