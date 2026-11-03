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
import { buildTemplateElements } from "./templateElements.js";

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
    "Priorities, in order: understand the narration; communicate the idea visually; choose the most suitable composition; create a clear hierarchy; add motion only when it helps explain; maintain visual continuity.",
    "Make visually rich, scene-specific compositions when the idea benefits from them. Combine coordinated subject illustrations, particles or paths, counters, labels, and diagrams when those clarify meaning. Do not force complexity into a simple scene.",
    "Avoid generic icon-only compositions when a concrete illustration, comparison, timeline, connected process, chart, map, or layered metaphor would explain the narration better.",
    "Choose what a viewer should see from the meaning of the topic and narration, not from a technology-first default.",
    "Return JSON matching the compact output contract in the planning brief. The server performs strict schema validation and permits only the listed keys, types, templates, and animations.",
    "Never produce HTML, CSS, JavaScript, executable code, arbitrary properties, or unsupported asset claims.",
    "Prefer clear storytelling, illustrations, typography, maps, timelines, connected diagrams, charts, objects, and environments when they fit.",
    "Use devices, dashboards, code, and network visuals only when the topic genuinely concerns them.",
    "A conceptual metaphor is allowed when a literal scene is hard to show. Keep compositions readable; use foreground, midground, and background layers to create depth where useful.",
    "Keep palette, typography, illustration style, and recurring motifs consistent across the video.",
    "Avoid repeating the same template on consecutive scenes unless the narration needs a deliberate visual sequence.",
    "Each composition must include a selectionRationale of at most 180 characters explaining why its treatment fits that specific scene.",
    "For a single-scene request, compare templateId with adjacentTemplateIds. Avoid matching a neighboring template unless the narration benefits from a deliberate repeat; if you repeat it, explain the sequence or continuity reason in selectionRationale.",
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
    defaultAnimation: template.defaultAnimation,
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
    elementCommonKeys: ["id", "type", "position", "dimensions", "zIndex", "layer", "animation"],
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
          type: "texture",
          texture: "paper",
          baseColor: continuity.palette.background,
          opacity: 0.12,
          scale: 1,
        },
        {
          type: "pattern",
          pattern: "dots",
          foregroundColor: continuity.palette.primary,
          backgroundColor: continuity.palette.background,
          opacity: 0.1,
          scale: 1,
          angle: 0,
        },
        {
          type: "layered",
          layers: [
            {
              type: "gradient",
              startColor: continuity.palette.background,
              endColor: continuity.palette.primary,
              angle: 45,
            },
            {
              type: "pattern",
              pattern: "dots",
              foregroundColor: continuity.palette.accent,
              backgroundColor: continuity.palette.background,
              opacity: 0.12,
              scale: 1,
            },
          ],
        },
        {
          type: "image",
          asset: { status: "unresolved", description: "An image of a relevant place or object" },
          fit: "cover",
          overlayColor: continuity.palette.background,
          overlayOpacity: 0.2,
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
          asset: { status: "unresolved", description: "Mountain at sunrise" },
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
          screen: { title: "Example", text: "Screen text", actions: ["Continue"] },
          style: { frameColor: "#222222", screenColor: "#FFFFFF" },
        },
        background: {
          asset: { status: "unresolved", description: "Paper texture" },
          style: { opacity: 1, fit: "cover" },
        },
      },
      assetReference: [
        { status: "unresolved", description: "A textual request; no image is available yet" },
        { status: "provider-asset", provider: "provider-name", providerAssetId: "provider-id" },
        {
          status: "stored",
          storageAssetId: "stored-asset-id",
          providerAssetId: "optional-provider-id",
        },
      ],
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
        shape: ["rectangle", "circle", "ellipse", "line", "arrow", "callout", "star"],
        diagramType: [
          "flow",
          "cycle",
          "hierarchy",
          "venn",
          "network",
          "labeled-object",
          "timeline",
          "comparison",
        ],
        backgroundType: [
          "solid",
          "gradient",
          "texture",
          "pattern",
          "layered",
          "image",
          "illustration",
        ],
        assetStatus: ["unresolved", "provider-asset", "stored"],
        chartType: ["bar", "line", "pie", "donut", "number"],
        deviceType: ["phone", "tablet", "laptop", "desktop"],
        animationType: visualAnimationTypes,
        easing: ["linear", "ease", "ease-in", "ease-out", "ease-in-out"],
        direction: ["up", "down", "left", "right"],
        cameraMovement: [
          "static",
          "zoom-in",
          "zoom-out",
          "pan-left",
          "pan-right",
          "pan-up",
          "pan-down",
          "follow",
        ],
        transitionType: ["cut", "fade", "wipe", "slide", "zoom"],
      },
      animation: {
        compositionShape: {
          entry: {
            type: "reveal",
            direction: "up",
            durationMs: 400,
            delayMs: 0,
            easing: "ease-out",
          },
          exit: { type: "fade", durationMs: 300, delayMs: 0, easing: "ease-in" },
        },
        elementVariants: [
          { type: "none" },
          {
            type: "slide-in",
            durationMs: 500,
            direction: "up",
            distance: 16,
            delayMs: 0,
            easing: "ease-out",
          },
          { type: "scale-in", durationMs: 500, from: 0.8, delayMs: 0, easing: "ease-out" },
          {
            type: "rotate",
            durationMs: 650,
            degrees: 12,
            direction: "clockwise",
            delayMs: 0,
            easing: "ease-in-out",
          },
          { type: "typewriter", durationMs: 900, delayMs: 0, easing: "linear" },
          { type: "counter", durationMs: 900, from: 0, to: 100, delayMs: 0, easing: "ease-out" },
          { type: "draw-line", durationMs: 800, delayMs: 0, easing: "ease-in-out" },
          { type: "pulse", durationMs: 500, repeats: 1, delayMs: 0, easing: "ease-in-out" },
          {
            type: "orbit",
            durationMs: 1_200,
            center: { x: 50, y: 50 },
            radius: 24,
            revolutions: 1,
            delayMs: 0,
            easing: "linear",
          },
          { type: "reveal", durationMs: 700, direction: "up", delayMs: 0, easing: "ease-out" },
          {
            type: "stagger",
            groupId: "labels",
            intervalMs: 100,
            durationMs: 450,
            delayMs: 0,
            easing: "ease-out",
          },
          { type: "parallax", durationMs: 700, strength: 0.2, delayMs: 0, easing: "ease-in-out" },
          {
            type: "camera-zoom",
            durationMs: 900,
            fromScale: 1,
            toScale: 1.15,
            delayMs: 0,
            easing: "ease-in-out",
          },
          {
            type: "camera-pan",
            durationMs: 900,
            from: { x: 52, y: 50 },
            to: { x: 48, y: 50 },
            delayMs: 0,
            easing: "ease-in-out",
          },
          { type: "pop", durationMs: 400, delayMs: 0, easing: "ease-out" },
        ],
        sharedTimingFields: { durationMs: "required for motion", delayMs: 0, easing: "ease-out" },
      },
      camera: {
        movement: "static",
        start: { x: 50, y: 50, scale: 1 },
        end: { x: 50, y: 50, scale: 1 },
        durationMs: 8000,
        delayMs: 0,
        easing: "ease-in-out",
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
        schemaVersion: "1.1",
        duration: sampleScene.duration,
        aspectRatio: "9:16",
        templateId: "TitleReveal",
        templateConfig: {
          title: "A thought crosses rooms",
          subtitle: "A change of environment can change context",
        },
        background: {
          type: "gradient",
          startColor: continuity.palette.background,
          endColor: continuity.palette.primary,
          angle: 45,
        },
        elements: [],
        animation: {
          entry: {
            type: "reveal",
            direction: "up",
            durationMs: 400,
            delayMs: 0,
            easing: "ease-out",
          },
          exit: { type: "fade", durationMs: 300, delayMs: 0, easing: "ease-in" },
        },
        camera: {
          movement: "static",
          start: { x: 50, y: 50, scale: 1 },
          end: { x: 50, y: 50, scale: 1 },
          durationMs: Math.min(sampleScene.duration * 1000, 10_000),
          delayMs: 0,
          easing: "ease-in-out",
        },
        transition: { type: "cut", durationMs: 0 },
        selectionRationale:
          "Layered typography explains the scene's central idea before its supporting detail.",
      },
    },
  };
  const brief = {
    projectTopic: input.projectTopic,
    scriptTitle: input.scriptTitle,
    requestedVisualStyle: { ...style, defaultPalette: style.defaultPalette },
    existingContinuity: continuity,
    adjacentTemplateIds: input.adjacentTemplateIds ?? null,
    scenes: selectedScenes,
    outputContract,
  };
  const parts = [
    "Create a coherent visual plan for these script scenes.",
    "First understand exactly what the narration means. Then choose the visual idea, the best template, a clear hierarchy, purposeful motion, and continuity in that order.",
    "Prefer several coordinated visual elements when they improve explanation: a detailed subject illustration, contextual particles or paths, a counter, and short supporting labels can work together. Do not force complexity into a simple scene.",
    "For example, when explaining the Sun's mass, a visible number counter can be supported by an unresolved Sun-image request, a few orbiting particles, and concise scale labels. Use those only if they help the narration; never copy them into unrelated scenes.",
    "Avoid repetitive generic icon-only compositions. Do not use phones, dashboards, computer screens, code, or technology graphics unless the subject genuinely concerns them.",
    "templateConfig is the sole source of truth for the selected template's content and layout. The server compiles its required visible elements from that config. Return elements only as additional supporting visuals; do not duplicate template titles, points, events, steps, map data, screen content, number values, or CTA messages.",
    "Choose a background that matches requestedVisualStyle and existingContinuity. Foreground, midground, and background layers may add depth where helpful. illustration.description is a vector illustration request, not a supplied raster. Image assets use explicit asset status: unresolved descriptions/generation requests, providerAssetId from an external provider, or storageAssetId for a stored asset. Never claim that text alone is an available image.",
    "Follow fieldShapes exactly. Objects are strict: do not add aliases or extra fields. Background and camera examples define exact shapes; the server generates template-owned elements and validates support elements.",
    "Values in allowedValues are choices, not literal output strings. Copy the structure of the valid examples and use appropriate real content. Omit optional fields when they are not needed.",
    "compositionExample only illustrates valid JSON shape; replace its scene content and choose a suitable registered template. Return exactly one composition for every requested scene.",
    "Return existingContinuity unchanged as visualContinuity. It is already configured for the selected style and keeps all scenes visually consistent.",
    "For every element, x/y is its center and width/height are percentages of the 9:16 canvas. Keep the complete box within 0–100 bounds and IDs unique. Overlap is allowed for intentional foreground/background layers; use zIndex and layer to establish depth.",
    "Use the requested scene duration, one clear primary message, a sensible camera path with matching start/end values, and a transition that respects adjacent scenes.",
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

function backgroundStyleForType(type) {
  return {
    solid: "solid",
    gradient: "gradient",
    texture: "textured",
    pattern: "textured",
    illustration: "environmental",
    image: "environmental",
  }[type];
}

function backgroundForStyle(backgroundStyle, continuity, scene) {
  const palette = continuity.palette;
  if (backgroundStyle === "solid") return { type: "solid", color: palette.background };
  if (backgroundStyle === "gradient") {
    return {
      type: "gradient",
      startColor: palette.background,
      endColor: palette.primary,
      angle: 45,
    };
  }
  if (backgroundStyle === "textured") {
    return {
      type: "texture",
      texture: "grain",
      baseColor: palette.background,
      opacity: 0.12,
      scale: 1,
    };
  }
  return {
    type: "illustration",
    description: `Subtle vector illustration inspired by: ${scene.visualDescription}`.slice(0, 300),
    overlayColor: palette.background,
    overlayOpacity: 0.12,
  };
}

function backgroundLayerForStyle(backgroundStyle, continuity, scene) {
  if (backgroundStyle !== "environmental") {
    const background = backgroundForStyle(backgroundStyle, continuity, scene);
    return { ...background, layer: "background", zIndex: 0, opacity: background.opacity ?? 1 };
  }
  return {
    type: "image",
    asset: {
      status: "unresolved",
      description: `A background image for: ${scene.visualDescription}`.slice(0, 300),
      generationRequest:
        `Create a subtle, subject-relevant background for: ${scene.visualDescription}`.slice(
          0,
          500,
        ),
    },
    fit: "cover",
    layer: "background",
    zIndex: 0,
    opacity: 0.16,
  };
}

function normalizeBackground(background, continuity, scene) {
  const targetStyle = continuity.backgroundStyle;
  if (background.type === "layered") {
    const firstLayer = background.layers[0];
    if (backgroundStyleForType(firstLayer?.type) !== targetStyle) {
      return {
        ...background,
        layers: [
          backgroundLayerForStyle(targetStyle, continuity, scene),
          ...background.layers.slice(1),
        ],
      };
    }
    return background;
  }
  return backgroundStyleForType(background.type) === targetStyle
    ? background
    : backgroundForStyle(targetStyle, continuity, scene);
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
    if (!template) throw new VisualPlanningError(`Unknown visual template: ${draft.templateId}.`);
    const templateConfig = template.configurationSchema.parse(draft.templateConfig);
    const supportedTypes = new Set(template?.elementTypes ?? []);
    const templateElements = buildTemplateElements(
      draft.templateId,
      templateConfig,
      checkedContinuity.palette,
      sourceScene.duration,
      template.defaultAnimation,
    );
    const templateText = new Set(
      templateElements
        .filter((element) => element.type === "text")
        .map(({ content }) => content.trim().toLocaleLowerCase()),
    );
    const templateTypes = new Set(templateElements.map(({ type }) => type));
    const templateOwnedSingletonTypes = new Set(["diagram", "map", "device"]);
    const reservedIds = new Set(templateElements.map(({ id }) => id));
    const supportElements = draft.elements
      .filter((element) => supportedTypes.has(element.type) && !element.templateRole)
      .filter(
        (element) =>
          !(templateOwnedSingletonTypes.has(element.type) && templateTypes.has(element.type)),
      )
      .filter(
        (element) =>
          !(
            element.type === "text" && templateText.has(element.content.trim().toLocaleLowerCase())
          ),
      )
      .map((element) => {
        const { templateRole: _templateRole, ...support } = element;
        if (!reservedIds.has(support.id)) {
          reservedIds.add(support.id);
          return support;
        }
        const renamedId = `support-${support.id}`.slice(0, 50);
        reservedIds.add(renamedId);
        return { ...support, id: renamedId };
      })
      .slice(0, Math.max(0, 30 - templateElements.length));
    const sceneDurationMs = sourceScene.duration * 1_000;
    const cameraDurationMs = Math.min(draft.camera.durationMs, sceneDurationMs);
    const sceneIndex = input.scenes.findIndex(({ sceneId }) => sceneId === draft.sceneId);
    const previousTemplateId = input.targetSceneId
      ? input.adjacentTemplateIds?.previous
      : response.compositions[sceneIndex - 1]?.templateId;
    const nextTemplateId = input.targetSceneId
      ? input.adjacentTemplateIds?.next
      : response.compositions[sceneIndex + 1]?.templateId;
    const repeatsNeighbor = [previousTemplateId, nextTemplateId].includes(draft.templateId);
    const rationaleLimit = repeatsNeighbor ? 220 : 300;
    let selectionRationale = draft.selectionRationale.trim().slice(0, rationaleLimit).trimEnd();
    if (
      repeatsNeighbor &&
      !/\b(repeat|repeated|continuity|sequence|intentional|same visual)\b/iu.test(
        selectionRationale,
      )
    ) {
      selectionRationale = `${selectionRationale} Intentional repetition maintains continuity across the sequence.`;
    }
    const normalizedDraft = {
      ...draft,
      schemaVersion: "1.1",
      templateConfig,
      selectionRationale,
      background: normalizeBackground(draft.background, checkedContinuity, sourceScene),
      camera: {
        ...draft.camera,
        durationMs: cameraDurationMs,
        delayMs: Math.min(draft.camera.delayMs ?? 0, sceneDurationMs - cameraDurationMs),
      },
      elements: [...templateElements, ...supportElements],
    };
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
