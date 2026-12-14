import test from "node:test";
import assert from "node:assert/strict";
import {
  createTemplateRegistry,
  defaultContinuity,
  generateVisualPlan,
  buildTemplateElements,
  templateElementBuilderIds,
  animationSchema,
  assetReferenceSchema,
  backgroundSchema,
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

const builtinTemplateConfigs = {
  TitleReveal: { title: "A curious title", subtitle: "A useful subtitle", overline: "SCIENCE" },
  KineticText: { text: "The world is changing", emphasisWords: ["changing"] },
  NumberCounter: { value: 93.4, label: "Percent of the sample", prefix: "≈", unit: "%" },
  Timeline: {
    events: [
      { label: "First event", date: "1905", description: "An early discovery" },
      { label: "Second event", date: "1915", description: "A later result" },
    ],
  },
  Comparison: {
    leftLabel: "Before",
    rightLabel: "After",
    leftPoints: ["Lower energy", "Shorter reach"],
    rightPoints: ["Higher energy", "Longer reach"],
  },
  ProcessFlow: {
    steps: [
      { label: "Prepare", description: "Gather materials" },
      { label: "React", description: "Combine them" },
      { label: "Observe", description: "Measure the result" },
    ],
  },
  MapAnimation: {
    region: "Northern Europe",
    locations: [
      { label: "Oslo", latitude: 59.91, longitude: 10.75 },
      { label: "Stockholm", latitude: 59.33, longitude: 18.06 },
    ],
    paths: [{ from: "Oslo", to: "Stockholm" }],
  },
  DeviceMockup: {
    deviceType: "tablet",
    screenTitle: "Field notes",
    screenText: "Record what you observe.",
    actions: ["Save note", "Add photo"],
  },
  Diagram: {
    diagramType: "network",
    nodes: [
      { id: "a", label: "Source" },
      { id: "b", label: "Result" },
    ],
    edges: [{ from: "a", to: "b", label: "causes" }],
  },
  IconAnimation: { iconName: "sun", label: "Our star" },
  QuoteReveal: { quote: "Nature uses patterns.", attribution: "Field journal" },
  ClosingCTA: { message: "Look closer", prompt: "What will you notice?" },
};

function modifyConfigValue(value) {
  if (typeof value === "string") return `${value} changed`;
  if (typeof value === "number") return value + 1;
  if (Array.isArray(value))
    return value.length ? [modifyConfigValue(value[0]), ...value.slice(1)] : ["added"];
  if (value && typeof value === "object") {
    const [firstKey] = Object.keys(value);
    return { ...value, [firstKey]: modifyConfigValue(value[firstKey]) };
  }
  return value;
}

function makeV11Composition(templateId, templateConfig, overrides = {}) {
  const continuity = defaultContinuity("colorful-educational");
  const template = visualTemplateRegistry.get(templateId);
  return {
    sceneId: "scene-v11",
    schemaVersion: "1.1",
    duration: 8,
    aspectRatio: "9:16",
    templateId,
    templateConfig,
    background: {
      type: "gradient",
      startColor: continuity.palette.background,
      endColor: continuity.palette.primary,
      angle: 45,
    },
    elements: buildTemplateElements(
      templateId,
      templateConfig,
      continuity.palette,
      8,
      template.defaultAnimation,
    ),
    animation: {
      entry: { type: "fade", durationMs: 350 },
      exit: { type: "fade", durationMs: 250 },
    },
    camera: {
      movement: "static",
      start: { x: 50, y: 50, scale: 1 },
      end: { x: 50, y: 50, scale: 1 },
      durationMs: 8_000,
    },
    transition: { type: "cut", durationMs: 0 },
    selectionRationale: "This treatment makes the scene's main idea clear and memorable.",
    visualStyleId: "colorful-educational",
    visualContinuity: continuity,
    ...overrides,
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

test("every built-in template config field changes its compiled visual elements", () => {
  assert.deepEqual(
    visualTemplateRegistry
      .list()
      .map(({ id }) => id)
      .sort(),
    [...templateElementBuilderIds].sort(),
  );
  for (const template of visualTemplateRegistry.list()) {
    const config = builtinTemplateConfigs[template.id];
    assert.ok(config, `${template.id} has a config fixture`);
    assert.equal(template.configurationSchema.safeParse(config).success, true, template.id);
    const initial = buildTemplateElements(
      template.id,
      config,
      defaultContinuity("colorful-educational").palette,
      8,
      template.defaultAnimation,
    );
    assert.equal(
      initial.find(({ animation }) => animation && animation.type !== "none").animation.type,
      template.defaultAnimation.type,
      `${template.id} consumes its registered default animation`,
    );
    for (const key of [...template.requiredConfig, ...template.optionalConfig]) {
      const changed = buildTemplateElements(
        template.id,
        { ...config, [key]: modifyConfigValue(config[key]) },
        defaultContinuity("colorful-educational").palette,
        8,
        template.defaultAnimation,
      );
      assert.notDeepEqual(changed, initial, `${template.id}.${key} is reflected in elements`);
    }
    assert.equal(
      visualCompositionSchema.safeParse(makeV11Composition(template.id, config)).success,
      true,
      `${template.id} compiles to a valid composition`,
    );
  }
});

test("template semantics render comparisons, connected flow, counters, devices, and closing messages", () => {
  const colors = defaultContinuity("colorful-educational").palette;
  const build = (id) =>
    buildTemplateElements(
      id,
      builtinTemplateConfigs[id],
      colors,
      8,
      visualTemplateRegistry.get(id).defaultAnimation,
    );
  const comparison = build("Comparison");
  assert.ok(comparison.some(({ templateRole }) => templateRole === "left-point-1"));
  assert.ok(comparison.some(({ templateRole }) => templateRole === "right-point-2"));
  const timeline = build("Timeline").find(({ templateRole }) => templateRole === "timeline");
  assert.equal(timeline.layout, "timeline-horizontal");
  assert.deepEqual(
    timeline.edges.map(({ from, to }) => [from, to]),
    [["event-1", "event-2"]],
  );
  const flow = build("ProcessFlow").find(({ templateRole }) => templateRole === "process-flow");
  assert.equal(flow.layout, "flow-connected-stages");
  assert.equal(flow.edges.length, flow.nodes.length - 1);
  const counter = build("NumberCounter");
  assert.match(counter.find(({ templateRole }) => templateRole === "value").content, /93\.4%/u);
  assert.equal(counter.find(({ templateRole }) => templateRole === "value").animation.to, 93.4);
  const device = build("DeviceMockup").find(({ templateRole }) => templateRole === "device");
  assert.deepEqual(device.screen.actions, ["Save note", "Add photo"]);
  const closing = build("ClosingCTA");
  assert.ok(closing.some(({ content }) => content === "Look closer"));
  assert.ok(closing.some(({ content }) => content === "What will you notice?"));
});

test("new animations validate timing, easing, and animation-specific values", () => {
  const validAnimations = [
    { type: "slide-in", durationMs: 400, direction: "left", delayMs: 100, easing: "ease-out" },
    { type: "scale-in", durationMs: 400, from: 0.7 },
    { type: "rotate", durationMs: 500, degrees: 25 },
    { type: "draw-line", durationMs: 800 },
    { type: "counter", durationMs: 800, from: 0, to: 93.4 },
    { type: "pulse", durationMs: 400, repeats: 2 },
    { type: "orbit", durationMs: 900, center: { x: 50, y: 50 }, radius: 20 },
    { type: "reveal", durationMs: 500, direction: "up" },
    { type: "stagger", durationMs: 400, groupId: "labels", intervalMs: 80 },
    { type: "parallax", durationMs: 700, strength: 0.2 },
    { type: "camera-zoom", durationMs: 600, fromScale: 1, toScale: 1.2 },
    { type: "camera-pan", durationMs: 600, from: { x: 52, y: 50 }, to: { x: 48, y: 50 } },
  ];
  for (const animation of validAnimations)
    assert.equal(animationSchema.safeParse(animation).success, true, animation.type);
  assert.equal(
    animationSchema.safeParse({
      type: "orbit",
      durationMs: 600,
      center: { x: 50, y: 50 },
      radius: 60,
    }).success,
    true,
  );
  assert.equal(
    animationSchema.safeParse({ type: "slide-in", durationMs: 0, direction: "left" }).success,
    false,
  );
  assert.equal(
    animationSchema.safeParse({ type: "rotate", durationMs: 500, degrees: 12, easing: "spring" })
      .success,
    false,
  );
});

test("camera movement validates direction, focus, and follow targets", () => {
  const base = makeV11Composition("IconAnimation", builtinTemplateConfigs.IconAnimation);
  const cameraFor = (movement, start, end, targetElementId) => ({
    ...base,
    camera: {
      movement,
      start,
      end,
      durationMs: 3_000,
      ...(targetElementId ? { targetElementId } : {}),
    },
  });
  const start = { x: 50, y: 50, scale: 1 };
  assert.equal(
    visualCompositionSchema.safeParse(cameraFor("zoom-in", start, { ...start, scale: 1.2 }))
      .success,
    true,
  );
  assert.equal(
    visualCompositionSchema.safeParse(cameraFor("zoom-out", start, { ...start, scale: 0.8 }))
      .success,
    true,
  );
  assert.equal(
    visualCompositionSchema.safeParse(cameraFor("pan-left", start, { x: 40, y: 50, scale: 1 }))
      .success,
    true,
  );
  assert.equal(
    visualCompositionSchema.safeParse(cameraFor("pan-down", start, { x: 50, y: 62, scale: 1 }))
      .success,
    true,
  );
  assert.equal(
    visualCompositionSchema.safeParse(cameraFor("follow", start, start, "template-icon")).success,
    true,
  );
  assert.equal(
    visualCompositionSchema.safeParse(cameraFor("zoom-in", start, { ...start, scale: 0.8 }))
      .success,
    false,
  );
  assert.equal(
    visualCompositionSchema.safeParse(cameraFor("follow", start, start, "missing-element")).success,
    false,
  );
});

test("asset references distinguish unresolved requests, provider assets, stored assets, and legacy data", () => {
  assert.equal(
    assetReferenceSchema.safeParse({ status: "unresolved", description: "A solar illustration" })
      .success,
    true,
  );
  assert.equal(
    assetReferenceSchema.safeParse({
      status: "provider-asset",
      provider: "image-service",
      providerAssetId: "provider-123",
    }).success,
    true,
  );
  assert.equal(
    assetReferenceSchema.safeParse({ status: "stored", storageAssetId: "asset-123" }).success,
    true,
  );
  assert.equal(
    assetReferenceSchema.safeParse({ description: "Old v1 reference", assetId: "unknown-kind-id" })
      .success,
    true,
  );

  const base = makeV11Composition("QuoteReveal", builtinTemplateConfigs.QuoteReveal);
  const image = {
    id: "support-image",
    type: "image",
    asset: { status: "unresolved", description: "A detailed Sun illustration" },
    position: { x: 50, y: 50 },
    dimensions: { width: 50, height: 50 },
    layer: "midground",
    style: { fit: "contain", opacity: 1, cornerRadius: 0 },
    zIndex: 25,
  };
  assert.equal(
    visualCompositionSchema.safeParse({ ...base, elements: [...base.elements, image] }).success,
    true,
  );
  assert.equal(
    visualCompositionSchema.safeParse({
      ...base,
      elements: [...base.elements, { ...image, asset: { description: "Legacy unresolved image" } }],
    }).success,
    false,
  );
  assert.equal(
    backgroundSchema.safeParse({
      type: "layered",
      layers: [
        { type: "gradient", startColor: "#FFF8E8", endColor: "#5568E8", angle: 45 },
        {
          type: "pattern",
          pattern: "dots",
          foregroundColor: "#F17854",
          backgroundColor: "#FFF8E8",
          opacity: 0.1,
          scale: 1,
        },
      ],
    }).success,
    true,
  );
});

test("schema 1.1 catches bounds, text overflow, missing template elements, and bad timings but permits intentional overlap", () => {
  const base = makeV11Composition("IconAnimation", builtinTemplateConfigs.IconAnimation);
  const overlapping = {
    id: "support-overlap",
    type: "shape",
    shape: "circle",
    position: { x: 50, y: 46 },
    dimensions: { width: 42, height: 34 },
    layer: "foreground",
    style: { fill: "#F17854", opacity: 0.5 },
    zIndex: 40,
  };
  assert.equal(
    visualCompositionSchema.safeParse({ ...base, elements: [...base.elements, overlapping] })
      .success,
    true,
  );
  assert.equal(
    visualCompositionSchema.safeParse({
      ...base,
      elements: [
        ...base.elements,
        { ...overlapping, position: { x: 99, y: 50 }, dimensions: { width: 10, height: 10 } },
      ],
    }).success,
    false,
  );
  const overflowingText = {
    id: "support-long-text",
    type: "text",
    content:
      "This is an extremely long line of text that cannot fit into this tiny visual box without overflowing its boundaries.",
    position: { x: 50, y: 50 },
    dimensions: { width: 10, height: 5 },
    style: { color: "#202438", fontRole: "body", size: "3xl", weight: "regular" },
    zIndex: 40,
  };
  assert.equal(
    visualCompositionSchema.safeParse({ ...base, elements: [...base.elements, overflowingText] })
      .success,
    false,
  );
  assert.equal(
    visualCompositionSchema.safeParse({ ...base, elements: base.elements.slice(1) }).success,
    false,
  );
  assert.equal(
    visualCompositionSchema.safeParse({
      ...base,
      elements: base.elements.map((element) =>
        element.templateRole === "icon"
          ? { ...element, animation: { type: "fade", durationMs: 9_000 } }
          : element,
      ),
    }).success,
    false,
  );
});

test("version 1.0 stored compositions remain compatible", () => {
  const legacy = {
    ...makeComposition("scene-legacy"),
    visualStyleId: "colorful-educational",
    visualContinuity: defaultContinuity("colorful-educational"),
  };
  assert.equal(legacy.schemaVersion, "1.0");
  assert.equal(visualCompositionSchema.safeParse(legacy).success, true);
});

test("visual planner creates one validated composition per scene with continuity metadata", async () => {
  let calls = 0;
  const provider = {
    async generateStructuredOutput({ jsonSchema, userPrompt }) {
      calls += 1;
      assert.equal(jsonSchema, undefined);
      assert.match(userPrompt, /supportedAnimationTypes/u);
      assert.match(userPrompt, /templateConfig is the sole source of truth/u);
      assert.match(userPrompt, /Do not use phones, dashboards/u);
      assert.doesNotMatch(userPrompt, /completeNarration/u);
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

test("visual planner bounds long rationales and explains repeated adjacent templates", async () => {
  const input = {
    ...makeInput(),
    targetSceneId: "scene-2",
    adjacentTemplateIds: { previous: "IconAnimation", next: null },
  };
  const plan = await generateVisualPlan({
    provider: {
      async generateStructuredOutput() {
        return {
          visualStyleId: "colorful-educational",
          visualContinuity: defaultContinuity("colorful-educational"),
          compositions: [
            makeComposition("scene-2", {
              duration: 7,
              selectionRationale: "This illustration matches the subject. ".repeat(20),
            }),
          ],
        };
      },
    },
    input,
  });

  const [composition] = plan.compositions;
  assert.ok(composition.selectionRationale.length <= 300);
  assert.match(composition.selectionRationale, /intentional repetition/iu);
  assert.equal(visualCompositionSchema.safeParse(composition).success, true);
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

test("visual planner keeps coordinated supporting imagery and purposeful motion", async () => {
  const input = { ...makeInput(), targetSceneId: "scene-1" };
  const continuity = defaultContinuity(input.visualStyleId);
  const plan = await generateVisualPlan({
    input,
    provider: {
      async generateStructuredOutput() {
        return {
          visualStyleId: input.visualStyleId,
          visualContinuity: continuity,
          compositions: [
            {
              sceneId: "scene-1",
              schemaVersion: "1.1",
              duration: 8,
              aspectRatio: "9:16",
              templateId: "NumberCounter",
              templateConfig: { value: 93.4, prefix: "≈", unit: "%", label: "Solar mass" },
              background: { type: "solid", color: continuity.palette.background },
              elements: [
                {
                  id: "sun-illustration",
                  type: "image",
                  asset: {
                    status: "unresolved",
                    description: "Detailed layered illustration of the Sun",
                    generationRequest:
                      "Create a warm, detailed solar illustration with visible convection texture.",
                  },
                  style: { fit: "contain", opacity: 1, cornerRadius: 0 },
                  position: { x: 50, y: 40 },
                  dimensions: { width: 46, height: 36 },
                  zIndex: 10,
                },
                {
                  id: "solar-particle",
                  type: "shape",
                  shape: "circle",
                  style: { fill: continuity.palette.accent, opacity: 1 },
                  position: { x: 72, y: 50 },
                  dimensions: { width: 3, height: 3 },
                  animation: {
                    type: "orbit",
                    center: { x: 50, y: 50 },
                    radius: 20,
                    durationMs: 2_000,
                    revolutions: 1,
                    easing: "linear",
                  },
                  zIndex: 15,
                },
              ],
              animation: {
                entry: { type: "reveal", durationMs: 450, direction: "up" },
                exit: { type: "fade", durationMs: 300 },
              },
              camera: {
                movement: "zoom-in",
                start: { x: 50, y: 50, scale: 1 },
                end: { x: 50, y: 50, scale: 1.08 },
                durationMs: 4_000,
              },
              transition: { type: "cut", durationMs: 0 },
              selectionRationale:
                "The solar illustration gives scale and the orbiting particle supports the mass comparison.",
            },
          ],
        };
      },
    },
  });
  const composition = plan.compositions[0];
  assert.equal(composition.schemaVersion, "1.1");
  assert.equal(
    composition.elements.some(({ type }) => type === "image"),
    true,
  );
  assert.equal(
    composition.elements.some(({ animation }) => animation?.type === "orbit"),
    true,
  );
  assert.equal(
    composition.elements.some(({ templateRole }) => templateRole === "value"),
    true,
  );
  assert.equal(composition.background.type, "gradient");
  assert.equal(visualCompositionSchema.safeParse(composition).success, true);
});

test("visual planner annotates repetitive provider output and reports invalid output", async () => {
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
  assert.equal(calls, 1);
  assert.equal(plan.compositions.length, 2);
  assert.match(plan.compositions[1].selectionRationale, /intentional repetition/iu);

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

test("schema 1.1 template-role validation survives JSONB round-trip when optional fields are omitted", () => {
  const continuity = defaultContinuity("colorful-educational");
  const templateConfig = {
    steps: [{ label: "Read prompt" }, { label: "Identify inputs" }],
  };
  const built = buildTemplateElements(
    "ProcessFlow",
    templateConfig,
    continuity.palette,
    7,
    visualTemplateRegistry.get("ProcessFlow").defaultAnimation,
  );
  const composition = {
    sceneId: "scene-1",
    schemaVersion: "1.1",
    duration: 7,
    aspectRatio: "9:16",
    visualStyleId: "colorful-educational",
    visualContinuity: continuity,
    templateId: "ProcessFlow",
    templateConfig,
    background: { type: "gradient", startColor: "#FFF8E8", endColor: "#5568E8", angle: 45 },
    elements: built,
    animation: {
      entry: { type: "fade", durationMs: 400, delayMs: 0, easing: "ease-out" },
      exit: { type: "fade", durationMs: 300, delayMs: 0, easing: "ease-out" },
    },
    camera: {
      movement: "static",
      start: { x: 50, y: 50, scale: 1 },
      end: { x: 50, y: 50, scale: 1 },
      durationMs: 7_000,
      delayMs: 0,
      easing: "ease-in-out",
    },
    transition: { type: "cut", durationMs: 0 },
    selectionRationale: "ProcessFlow outlines ordered steps clearly.",
  };
  const roundTripped = JSON.parse(JSON.stringify(composition));
  const parsed = visualCompositionSchema.parse(roundTripped);
  assert.equal(parsed.templateId, "ProcessFlow");
});
