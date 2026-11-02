import { z } from "zod";
import { LLMResponseError } from "@shorts/ai-providers";
import {
  defaultContinuity,
  visualCompositionSchema,
  visualPlanResponseSchema,
  visualContinuitySchema,
} from "./compositionSchema.js";
import {
  getVisualStyle,
  visualAnimationTypes,
  visualElementTypes,
  visualTemplateRegistry,
} from "./registries.js";

export class VisualPlanningError extends Error {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "VisualPlanningError";
    this.code = "VISUAL_PLAN_INVALID";
  }
}

const sceneInputSchema = z
  .object({
    sceneId: z.string().trim().min(1).max(128),
    narration: z.string().trim().min(1).max(1_200),
    visualDescription: z.string().trim().min(3).max(500),
    mood: z.string().trim().min(2).max(60),
    duration: z.number().int().min(1).max(60),
  })
  .strict();

export const visualPlanningInputSchema = z
  .object({
    projectTopic: z.string().trim().min(1).max(2_000),
    scriptTitle: z.string().trim().min(2).max(120),
    narration: z.string().trim().min(1).max(8_000),
    scenes: z.array(sceneInputSchema).min(1).max(12),
    visualStyleId: z.string().trim().min(1).max(50),
    targetSceneId: z.string().trim().min(1).max(128).optional(),
    continuity: visualContinuitySchema.optional(),
    adjacentTemplateIds: z
      .object({
        previous: z.string().trim().min(1).max(60).nullable(),
        next: z.string().trim().min(1).max(60).nullable(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (!getVisualStyle(input.visualStyleId)) {
      ctx.addIssue({
        code: "custom",
        path: ["visualStyleId"],
        message: "Choose a registered visual style.",
      });
    }
    if (
      input.targetSceneId &&
      !input.scenes.some(({ sceneId }) => sceneId === input.targetSceneId)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["targetSceneId"],
        message: "The target scene is not part of the script.",
      });
    }
    if (input.continuity && input.continuity.visualStyleId !== input.visualStyleId) {
      ctx.addIssue({
        code: "custom",
        path: ["continuity", "visualStyleId"],
        message: "The supplied continuity must use the selected style.",
      });
    }
  });

/** @typedef {z.infer<typeof visualPlanningInputSchema>} VisualPlanningInput */

function scenesWithContext(scenes) {
  return scenes.map((scene, index) => ({
    ...scene,
    previousScene:
      index > 0
        ? {
            narration: scenes[index - 1].narration,
            visualDescription: scenes[index - 1].visualDescription,
            mood: scenes[index - 1].mood,
          }
        : null,
    nextScene:
      index < scenes.length - 1
        ? {
            narration: scenes[index + 1].narration,
            visualDescription: scenes[index + 1].visualDescription,
            mood: scenes[index + 1].mood,
          }
        : null,
  }));
}

function buildSystemPrompt() {
  return [
    "You are a general-purpose visual planner for short explainer videos.",
    "Choose what a viewer should see from the meaning of the topic and narration, not from a technology-first default.",
    "Return JSON matching the compact output contract in the planning brief. The server performs strict schema validation and permits only the listed keys, types, templates, and animations.",
    "Never produce HTML, CSS, JavaScript, executable code, arbitrary properties, or unsupported asset claims.",
    "Prefer clear storytelling, simple illustrations, typography, maps, timelines, diagrams, charts, objects, or environments when they fit.",
    "Use devices, dashboards, code, and network visuals only when the topic genuinely concerns them.",
    "A conceptual metaphor is allowed when a literal scene is hard to show. Keep compositions readable and avoid decorative complexity.",
    "Keep palette, typography, illustration style, and recurring motifs consistent across the video.",
    "Avoid repeating the same template on consecutive scenes unless the narration needs a deliberate visual sequence.",
    "Each composition must include a brief selectionRationale explaining why its treatment fits that specific scene.",
    "Return one JSON object only. Do not add commentary or keys outside the output contract.",
  ].join(" ");
}

function buildUserPrompt(input, correction = null) {
  const style = getVisualStyle(input.visualStyleId);
  const registered = visualTemplateRegistry.list().map((template) => ({
    id: template.id,
    category: template.category,
    description: template.description,
    supportedElementTypes: template.elementTypes,
    requiredConfig: template.requiredConfig,
    optionalConfig: template.optionalConfig,
  }));
  const scenes = scenesWithContext(input.scenes);
  const selectedScenes = input.targetSceneId
    ? scenes.filter(({ sceneId }) => sceneId === input.targetSceneId)
    : scenes;
  const sampleScene = selectedScenes[0];
  const continuity = input.continuity ?? defaultContinuity(input.visualStyleId);
  const outputContract = {
    responseKeys: ["visualStyleId", "visualContinuity", "compositions"],
    compositionKeys: [
      "sceneId",
      "schemaVersion",
      "duration",
      "aspectRatio",
      "templateId",
      "templateConfig",
      "background",
      "elements",
      "animation",
      "camera",
      "transition",
      "selectionRationale",
    ],
    elementCommonKeys: ["id", "type", "position", "dimensions", "zIndex", "animation"],
    elementSpecificKeys: {
      text: ["content", "style"],
      image: ["asset", "style"],
      icon: ["iconName", "label", "style"],
      shape: ["shape", "label", "style"],
      diagram: ["diagramType", "nodes", "edges", "style"],
      chart: ["chartType", "title", "data", "style"],
      map: ["region", "locations", "routes", "style"],
      device: ["deviceType", "screen", "style"],
      background: ["asset", "style"],
    },
    supportedElementTypes: visualElementTypes,
    supportedAnimationTypes: visualAnimationTypes,
    templates: registered,
    fieldShapes: {
      visualContinuity: {
        visualStyleId: input.visualStyleId,
        palette: continuity.palette,
        typography: continuity.typography,
        illustrationStyle: continuity.illustrationStyle,
        backgroundStyle: continuity.backgroundStyle,
        recurringMotifs: continuity.recurringMotifs,
      },
      background: [
        { type: "solid", color: continuity.palette.background },
        {
          type: "gradient",
          startColor: continuity.palette.background,
          endColor: continuity.palette.primary,
          angle: 45,
        },
        {
          type: "illustration",
          description: "visual description",
          overlayColor: continuity.palette.accent,
          overlayOpacity: 0.2,
        },
      ],
      elementShapes: {
        text: {
          content: "Title",
          style: {
            color: "#FFFFFF",
            fontRole: "heading",
            size: "lg",
            weight: "bold",
            align: "center",
          },
        },
        image: {
          asset: { description: "Mountain at sunrise" },
          style: { fit: "cover", opacity: 1, cornerRadius: 0 },
        },
        icon: { iconName: "mountain", style: { color: "#FFFFFF", size: 64, strokeWidth: 2 } },
        shape: { shape: "circle", style: { fill: "#3366CC", strokeWidth: 0, opacity: 1 } },
        diagram: {
          diagramType: "flow",
          nodes: [
            { id: "a", label: "Start" },
            { id: "b", label: "End" },
          ],
          edges: [],
          style: { nodeColor: "#3366CC", edgeColor: "#FFFFFF", labelColor: "#FFFFFF" },
        },
        chart: {
          chartType: "bar",
          data: [{ label: "Example", value: 1 }],
          style: { primaryColor: "#3366CC", showLabels: true },
        },
        map: {
          region: "Region",
          locations: [{ label: "Place", latitude: 0, longitude: 0 }],
          routes: [],
          style: { landColor: "#55AA55", waterColor: "#6699CC", markerColor: "#FF6633" },
        },
        device: {
          deviceType: "phone",
          screen: { title: "Example", text: "Screen text" },
          style: { frameColor: "#222222", screenColor: "#FFFFFF" },
        },
        background: {
          asset: { description: "Paper texture" },
          style: { opacity: 1, fit: "cover" },
        },
      },
      allowedValues: {
        typographyHeading: ["sans", "serif", "display", "mono"],
        typographyBody: ["sans", "serif", "mono"],
        illustrationStyle: [
          "flat-2d",
          "layered-2-5d",
          "isometric",
          "editorial",
          "cinematic",
          "line-art",
          "mixed",
        ],
        backgroundStyle: ["solid", "gradient", "textured", "environmental"],
        textFontRole: ["heading", "body", "display", "mono"],
        textSize: ["xs", "sm", "md", "lg", "xl", "2xl", "3xl"],
        textWeight: ["regular", "medium", "semibold", "bold"],
        textAlign: ["left", "center", "right"],
        fit: ["cover", "contain"],
        shape: ["rectangle", "circle", "line", "arrow", "callout", "star"],
        diagramType: ["flow", "cycle", "hierarchy", "venn", "network", "labeled-object"],
        chartType: ["bar", "line", "pie", "donut", "number"],
        deviceType: ["phone", "tablet", "laptop", "desktop"],
        animationType: visualAnimationTypes,
        easing: ["linear", "ease", "ease-in", "ease-out", "ease-in-out"],
        direction: ["up", "down", "left", "right"],
        cameraMovement: ["static", "pan", "zoom", "tilt", "parallax"],
        transitionType: ["cut", "fade", "wipe", "slide", "zoom"],
      },
      animation: {
        compositionShape: {
          entry: { type: "fade", durationMs: 400 },
          exit: { type: "fade", durationMs: 300 },
        },
        elementVariants: [
          { type: "none" },
          { type: "fade", durationMs: 500 },
          { type: "slide", durationMs: 500, direction: "up" },
          { type: "scale", durationMs: 500, from: 0.8 },
          { type: "typewriter", durationMs: 900 },
          { type: "count-up", durationMs: 900 },
          { type: "draw", durationMs: 800 },
          { type: "pulse", durationMs: 500, repeats: 1 },
          { type: "float", durationMs: 700, direction: "up" },
          { type: "reveal", durationMs: 700, direction: "up" },
          { type: "parallax", durationMs: 700, strength: 0.2 },
          { type: "pop", durationMs: 400 },
        ],
        sharedOptionalFields: { delayMs: 0, easing: "ease-out" },
      },
      camera: {
        movement: "static",
        start: { x: 50, y: 50, scale: 1 },
        end: { x: 50, y: 50, scale: 1 },
        durationMs: 8000,
      },
      transition: { type: "cut", durationMs: 0 },
      elementOuterFields: {
        id: "example-object",
        position: { x: 50, y: 50 },
        dimensions: { width: 24, height: 18 },
        zIndex: 1,
        animation: { type: "pop", durationMs: 400 },
      },
      compositionExample: {
        sceneId: sampleScene.sceneId,
        schemaVersion: "1.0",
        duration: sampleScene.duration,
        aspectRatio: "9:16",
        templateId: "IconAnimation",
        templateConfig: { iconName: "example-object", label: "Example concept" },
        background: { type: "solid", color: continuity.palette.background },
        elements: [
          {
            id: "example-object",
            type: "icon",
            iconName: "example-object",
            label: "Example concept",
            position: { x: 50, y: 45 },
            dimensions: { width: 24, height: 18 },
            style: { color: continuity.palette.primary, size: 64, strokeWidth: 2 },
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
          durationMs: Math.min(sampleScene.duration * 1000, 10_000),
        },
        transition: { type: "cut", durationMs: 0 },
        selectionRationale: "A simple icon gives the viewer a clear visual anchor for the idea.",
      },
    },
  };
  const brief = {
    projectTopic: input.projectTopic,
    scriptTitle: input.scriptTitle,
    completeNarration: input.narration,
    requestedVisualStyle: { ...style, defaultPalette: style.defaultPalette },
    existingContinuity: continuity,
    adjacentTemplateIds: input.adjacentTemplateIds ?? null,
    scenes: selectedScenes,
    outputContract,
  };
  const parts = [
    "Create a coherent visual plan for these script scenes.",
    "Analyze topic and scene meaning first; template examples are guidance, not rigid rules.",
    "Choose only elements that directly clarify or strengthen the story. A brief explanation of the fit is required.",
    "Follow fieldShapes exactly. Objects are strict: do not add aliases or extra fields. In particular, background must use one listed type (its color is not under style), image assets use asset.description (never src), and composition animation has entry and exit objects (never animation.type).",
    "Values in allowedValues are choices, not literal output strings. Copy the structure of the valid examples and use appropriate real content. Omit optional fields when they are not needed.",
    "compositionExample only illustrates valid JSON shape; replace its scene content and choose a suitable registered template. Return exactly one composition for every requested scene.",
    "Return existingContinuity unchanged as visualContinuity. It is already configured for the selected style and keeps all scenes visually consistent.",
    "For every element, use normalized x/y position and width/height in percentages of the 9:16 canvas. Keep IDs unique per scene.",
    "Use the requested scene duration, one clear primary message, and a transition that respects adjacent scenes.",
    `Visual planning brief: ${JSON.stringify(brief)}`,
  ];
  if (correction) {
    parts.push(
      `The previous response failed validation: ${correction.issues.join(" ")}`,
      `Previous response to repair: ${correction.raw}`,
      `Return the corrected JSON object only. This is correction attempt ${correction.attempt} of ${correction.total}.`,
    );
  }
  return parts.join("\n");
}

function validationIssues(error) {
  if (error instanceof LLMResponseError)
    return ["Return valid JSON matching the visual plan schema."];
  if (error instanceof VisualPlanningError) return [error.message];
  if (error instanceof z.ZodError) {
    return error.issues.map((issue) => `${issue.path.join(".") || "response"}: ${issue.message}`);
  }
  return null;
}

function validateResponse(raw, input) {
  const response = visualPlanResponseSchema.parse(raw);
  if (response.visualStyleId !== input.visualStyleId) {
    throw new VisualPlanningError("The visual plan changed the requested visual style.");
  }
  const continuity = input.continuity ?? response.visualContinuity;
  const checkedContinuity = visualContinuitySchema.parse(continuity);
  if (checkedContinuity.visualStyleId !== input.visualStyleId) {
    throw new VisualPlanningError("The visual continuity does not match the selected style.");
  }
  const expected = input.targetSceneId
    ? input.scenes.filter(({ sceneId }) => sceneId === input.targetSceneId)
    : input.scenes;
  const expectedById = new Map(expected.map((scene) => [scene.sceneId, scene]));
  const compositionIds = response.compositions.map(({ sceneId }) => sceneId);
  if (new Set(compositionIds).size !== compositionIds.length) {
    throw new VisualPlanningError("Visual plan contains duplicate scene IDs.");
  }
  if (
    compositionIds.length !== expected.length ||
    compositionIds.some((id) => !expectedById.has(id))
  ) {
    throw new VisualPlanningError(
      "Visual plan must contain exactly one composition for each requested scene.",
    );
  }
  const compositions = response.compositions.map((draft) => {
    const sourceScene = expectedById.get(draft.sceneId);
    if (draft.duration !== sourceScene.duration) {
      throw new VisualPlanningError(
        `Scene ${draft.sceneId} composition duration must match its script scene.`,
      );
    }
    const template = visualTemplateRegistry.get(draft.templateId);
    const supportedTypes = new Set(template?.elementTypes ?? []);
    const compatibleElements = draft.elements.filter((element) => supportedTypes.has(element.type));
    const normalizedDraft =
      compatibleElements.length > 0 && compatibleElements.length < draft.elements.length
        ? { ...draft, elements: compatibleElements }
        : draft;
    return visualCompositionSchema.parse({
      ...normalizedDraft,
      visualStyleId: input.visualStyleId,
      visualContinuity: checkedContinuity,
    });
  });
  const orderedCompositions = expected.map(({ sceneId }) =>
    compositions.find((composition) => composition.sceneId === sceneId),
  );

  const explainsRepeat = (composition) =>
    /\b(repeat|repeated|continuity|sequence|intentional|same visual)\b/iu.test(
      composition.selectionRationale,
    );
  const repeatedWithoutReason = orderedCompositions.some((composition, index) => {
    const previous = orderedCompositions[index - 1];
    const next = orderedCompositions[index + 1];
    const repeatsNeighbor =
      (previous && previous.templateId === composition.templateId) ||
      (next && next.templateId === composition.templateId) ||
      (input.targetSceneId &&
        [input.adjacentTemplateIds?.previous, input.adjacentTemplateIds?.next].includes(
          composition.templateId,
        ));
    return repeatsNeighbor && !explainsRepeat(composition);
  });
  if (repeatedWithoutReason) {
    throw new VisualPlanningError(
      "Consecutive scenes should use different templates unless the selection rationale explains the intentional repetition.",
    );
  }

  return {
    visualStyleId: input.visualStyleId,
    visualContinuity: checkedContinuity,
    compositions: orderedCompositions,
  };
}

/**
 * Builds one coherent multi-scene plan, or regenerates only targetSceneId when supplied.
 * @param {{provider: import('../../../ai-providers/src/contract.js').LLMProvider, input: VisualPlanningInput}} args
 */
export async function generateVisualPlan({ provider, input }) {
  const parsedInput = visualPlanningInputSchema.parse(input);
  let correction = null;
  const maxAttempts = Math.max(2, provider.maxAttempts ?? 2);
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let raw;
    try {
      raw = await provider.generateStructuredOutput({
        systemPrompt: buildSystemPrompt(),
        userPrompt: buildUserPrompt(parsedInput, correction),
        context: parsedInput,
      });
      return validateResponse(raw, parsedInput);
    } catch (error) {
      const issues = validationIssues(error);
      if (!issues) throw error;
      if (attempt === maxAttempts - 1 || provider.remainingAttempts === 0) {
        const correctionCount =
          attempt === 1 ? "one correction attempt" : `${attempt} correction attempts`;
        throw new VisualPlanningError(
          `Visual plan remained invalid after ${correctionCount}: ${issues.join(" ")}`,
          { cause: error },
        );
      }
      correction = {
        issues,
        raw: JSON.stringify(raw ?? error.raw ?? { error: error.message }),
        attempt: attempt + 1,
        total: maxAttempts - 1,
      };
    }
  }
  throw new VisualPlanningError("Visual planner did not return a valid plan.");
}
