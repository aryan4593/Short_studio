import { z } from "zod";
import {
  getVisualStyle,
  visualTemplateConfigSchema,
  visualTemplateRegistry,
} from "./registries.js";
import { buildTemplateElements, templateElementBuilderIds } from "./templateElements.js";

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/u);
const normalizedValue = z.number().min(0).max(100);

export const positionSchema = z.object({ x: normalizedValue, y: normalizedValue }).strict();
export const dimensionsSchema = z
  .object({ width: z.number().gt(0).max(100), height: z.number().gt(0).max(100) })
  .strict();

const durationFields = {
  durationMs: z.number().int().min(1).max(10_000),
  delayMs: z.number().int().min(0).max(10_000).default(0),
  easing: z.enum(["linear", "ease", "ease-in", "ease-out", "ease-in-out"]).default("ease-out"),
};
const timedGroupFields = {
  groupId: z.string().trim().min(1).max(60).optional(),
};
export const animationSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none") }).strict(),
  z.object({ type: z.literal("fade"), ...durationFields }).strict(),
  z
    .object({
      type: z.literal("slide"),
      ...durationFields,
      direction: z.enum(["up", "down", "left", "right"]),
    })
    .strict(),
  z
    .object({
      type: z.literal("slide-in"),
      ...durationFields,
      ...timedGroupFields,
      direction: z.enum(["up", "down", "left", "right"]),
      distance: z.number().min(0).max(100).default(20),
    })
    .strict(),
  z
    .object({
      type: z.literal("scale"),
      ...durationFields,
      from: z.number().min(0.1).max(2).default(0.8),
    })
    .strict(),
  z
    .object({
      type: z.literal("scale-in"),
      ...durationFields,
      ...timedGroupFields,
      from: z.number().min(0.1).max(2).default(0.8),
    })
    .strict(),
  z
    .object({
      type: z.literal("rotate"),
      ...durationFields,
      ...timedGroupFields,
      degrees: z.number().finite().min(-1_080).max(1_080),
      direction: z.enum(["clockwise", "counterclockwise"]).default("clockwise"),
    })
    .strict(),
  z.object({ type: z.literal("typewriter"), ...durationFields }).strict(),
  z.object({ type: z.literal("count-up"), ...durationFields }).strict(),
  z
    .object({
      type: z.literal("counter"),
      ...durationFields,
      ...timedGroupFields,
      from: z.number().finite(),
      to: z.number().finite(),
    })
    .strict(),
  z.object({ type: z.literal("draw"), ...durationFields }).strict(),
  z.object({ type: z.literal("draw-line"), ...durationFields, ...timedGroupFields }).strict(),
  z
    .object({
      type: z.literal("pulse"),
      ...durationFields,
      ...timedGroupFields,
      repeats: z.number().int().min(1).max(5).default(1),
    })
    .strict(),
  z
    .object({
      type: z.literal("orbit"),
      ...durationFields,
      ...timedGroupFields,
      center: positionSchema,
      radius: z.number().gt(0).max(100),
      direction: z.enum(["clockwise", "counterclockwise"]).default("clockwise"),
      revolutions: z.number().min(0.1).max(5).default(1),
    })
    .strict(),
  z
    .object({
      type: z.literal("float"),
      ...durationFields,
      direction: z.enum(["up", "down"]).default("up"),
    })
    .strict(),
  z
    .object({
      type: z.literal("reveal"),
      ...durationFields,
      ...timedGroupFields,
      direction: z.enum(["up", "down", "left", "right"]).default("up"),
    })
    .strict(),
  z
    .object({
      type: z.literal("stagger"),
      durationMs: z.number().int().min(1).max(10_000),
      delayMs: z.number().int().min(0).max(10_000).default(0),
      easing: z.enum(["linear", "ease", "ease-in", "ease-out", "ease-in-out"]).default("ease-out"),
      groupId: z.string().trim().min(1).max(60),
      intervalMs: z.number().int().min(0).max(2_000),
    })
    .strict(),
  z
    .object({
      type: z.literal("parallax"),
      ...durationFields,
      ...timedGroupFields,
      strength: z.number().min(0).max(1).default(0.2),
    })
    .strict(),
  z.object({ type: z.literal("pop"), ...durationFields, ...timedGroupFields }).strict(),
  z
    .object({
      type: z.literal("camera-zoom"),
      ...durationFields,
      fromScale: z.number().min(0.5).max(3),
      toScale: z.number().min(0.5).max(3),
    })
    .strict(),
  z
    .object({
      type: z.literal("camera-pan"),
      ...durationFields,
      from: positionSchema,
      to: positionSchema,
    })
    .strict(),
]);

const textStyleSchema = z
  .object({
    color: hexColor,
    fontRole: z.enum(["heading", "body", "display", "mono"]),
    size: z.enum(["xs", "sm", "md", "lg", "xl", "2xl", "3xl"]),
    weight: z.enum(["regular", "medium", "semibold", "bold"]),
    align: z.enum(["left", "center", "right"]).default("center"),
    backgroundColor: hexColor.optional(),
    emphasisWords: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
  })
  .strict();
const iconStyleSchema = z
  .object({
    color: hexColor,
    size: z.number().min(8).max(256),
    strokeWidth: z.number().min(0.5).max(8).default(2),
  })
  .strict();
const shapeStyleSchema = z
  .object({
    fill: hexColor,
    stroke: hexColor.optional(),
    strokeWidth: z.number().min(0).max(16).default(0),
    opacity: z.number().min(0).max(1).default(1),
  })
  .strict();
const diagramNodeSchema = z
  .object({
    id: z.string().trim().min(1).max(40),
    label: z.string().trim().min(1).max(100),
    detail: z.string().trim().max(220).optional(),
  })
  .strict();
const diagramEdgeSchema = z
  .object({
    from: z.string().trim().min(1).max(40),
    to: z.string().trim().min(1).max(40),
    label: z.string().trim().max(80).optional(),
  })
  .strict();
const assetReferenceV2Schema = z.discriminatedUnion("status", [
  z
    .object({
      status: z.literal("unresolved"),
      description: z.string().trim().min(3).max(300),
      generationRequest: z.string().trim().min(3).max(500).optional(),
    })
    .strict(),
  z
    .object({
      status: z.literal("provider-asset"),
      provider: z.string().trim().min(1).max(80),
      providerAssetId: z.string().trim().min(1).max(200),
      description: z.string().trim().min(3).max(300).optional(),
      generationRequest: z.string().trim().min(3).max(500).optional(),
    })
    .strict(),
  z
    .object({
      status: z.literal("stored"),
      storageAssetId: z.string().trim().min(1).max(200),
      provider: z.string().trim().min(1).max(80).optional(),
      providerAssetId: z.string().trim().min(1).max(200).optional(),
      description: z.string().trim().min(3).max(300).optional(),
      generationRequest: z.string().trim().min(3).max(500).optional(),
    })
    .strict(),
]);

/** Legacy 1.0 asset references are retained; an old assetId is deliberately not
 * reinterpreted as either a provider ID or a stored-asset ID. */
export const assetReferenceSchema = z.union([
  assetReferenceV2Schema,
  z
    .object({
      description: z.string().trim().min(3).max(300),
      assetId: z.string().trim().min(1).max(128).optional(),
    })
    .strict(),
]);

const baseElement = {
  id: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,50}$/u),
  position: positionSchema,
  dimensions: dimensionsSchema,
  zIndex: z.number().int().min(0).max(100),
  layer: z.enum(["background", "midground", "foreground"]).optional(),
  templateRole: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]{1,60}$/u)
    .optional(),
  animation: animationSchema.optional(),
};
const element = (type, fields) =>
  z.object({ ...baseElement, type: z.literal(type), ...fields }).strict();

export const visualElementSchema = z.discriminatedUnion("type", [
  element("text", { content: z.string().trim().min(1).max(500), style: textStyleSchema }),
  element("image", {
    asset: assetReferenceSchema,
    style: z
      .object({
        fit: z.enum(["cover", "contain"]),
        opacity: z.number().min(0).max(1),
        cornerRadius: z.number().min(0).max(50),
      })
      .strict(),
  }),
  element("icon", {
    iconName: z
      .string()
      .trim()
      .regex(/^[a-z0-9-]{1,50}$/u),
    label: z.string().trim().max(120).optional(),
    style: iconStyleSchema,
  }),
  element("shape", {
    shape: z.enum(["rectangle", "circle", "ellipse", "line", "arrow", "callout", "star"]),
    label: z.string().trim().max(120).optional(),
    style: shapeStyleSchema,
  }),
  element("diagram", {
    diagramType: z.enum([
      "flow",
      "cycle",
      "hierarchy",
      "venn",
      "network",
      "labeled-object",
      "timeline",
      "comparison",
    ]),
    nodes: z.array(diagramNodeSchema).min(2).max(12),
    edges: z.array(diagramEdgeSchema).max(20),
    layout: z.enum(["auto", "flow-connected-stages", "timeline-horizontal", "cycle"]).optional(),
    style: z.object({ nodeColor: hexColor, edgeColor: hexColor, labelColor: hexColor }).strict(),
  }),
  element("chart", {
    chartType: z.enum(["bar", "line", "pie", "donut", "number"]),
    title: z.string().trim().max(120).optional(),
    data: z
      .array(
        z.object({ label: z.string().trim().min(1).max(80), value: z.number().finite() }).strict(),
      )
      .min(1)
      .max(12),
    style: z
      .object({
        primaryColor: hexColor,
        secondaryColor: hexColor.optional(),
        showLabels: z.boolean(),
      })
      .strict(),
  }),
  element("map", {
    region: z.string().trim().min(1).max(120),
    locations: z
      .array(
        z
          .object({
            label: z.string().trim().min(1).max(80),
            latitude: z.number().min(-90).max(90),
            longitude: z.number().min(-180).max(180),
          })
          .strict(),
      )
      .min(1)
      .max(12),
    routes: z
      .array(
        z
          .object({ from: z.string().trim().min(1).max(80), to: z.string().trim().min(1).max(80) })
          .strict(),
      )
      .max(12),
    style: z.object({ landColor: hexColor, waterColor: hexColor, markerColor: hexColor }).strict(),
  }),
  element("device", {
    deviceType: z.enum(["phone", "tablet", "laptop", "desktop"]),
    screen: z
      .object({
        title: z.string().trim().max(100),
        text: z.string().trim().max(300),
        actionLabel: z.string().trim().max(60).optional(),
        actions: z.array(z.string().trim().min(1).max(50)).max(3).optional(),
      })
      .strict(),
    style: z.object({ frameColor: hexColor, screenColor: hexColor }).strict(),
  }),
  element("background", {
    asset: assetReferenceSchema,
    style: z
      .object({ opacity: z.number().min(0).max(1), fit: z.enum(["cover", "contain"]) })
      .strict(),
  }),
]);

const backgroundLayerFields = () => ({
  layer: z.enum(["background", "midground", "foreground"]).default("background"),
  zIndex: z.number().int().min(0).max(100).default(0),
  opacity: z.number().min(0).max(1).default(1),
});

/** A schema-validated visual primitive with an explicitly supported type. */
/** @typedef {z.infer<typeof visualElementSchema>} VisualElement */

export const backgroundSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("solid"), color: hexColor }).strict(),
  z
    .object({
      type: z.literal("gradient"),
      startColor: hexColor,
      endColor: hexColor,
      angle: z.number().int().min(0).max(359),
    })
    .strict(),
  z
    .object({
      type: z.literal("illustration"),
      description: z.string().trim().min(3).max(300),
      overlayColor: hexColor.optional(),
      overlayOpacity: z.number().min(0).max(1).default(0),
    })
    .strict(),
  z
    .object({
      type: z.literal("texture"),
      texture: z.enum(["grain", "paper", "canvas", "noise"]),
      baseColor: hexColor,
      opacity: z.number().min(0).max(1),
      scale: z.number().min(0.1).max(4),
    })
    .strict(),
  z
    .object({
      type: z.literal("pattern"),
      pattern: z.enum(["dots", "grid", "lines", "stars", "waves"]),
      foregroundColor: hexColor,
      backgroundColor: hexColor,
      opacity: z.number().min(0).max(1),
      scale: z.number().min(0.1).max(4),
      angle: z.number().int().min(0).max(359).default(0),
    })
    .strict(),
  z
    .object({
      type: z.literal("image"),
      asset: assetReferenceSchema,
      fit: z.enum(["cover", "contain"]).default("cover"),
      overlayColor: hexColor.optional(),
      overlayOpacity: z.number().min(0).max(1).default(0),
    })
    .strict(),
  z
    .object({
      type: z.literal("layered"),
      layers: z
        .array(
          z.discriminatedUnion("type", [
            z
              .object({ type: z.literal("solid"), color: hexColor, ...backgroundLayerFields() })
              .strict(),
            z
              .object({
                type: z.literal("gradient"),
                startColor: hexColor,
                endColor: hexColor,
                angle: z.number().int().min(0).max(359),
                ...backgroundLayerFields(),
              })
              .strict(),
            z
              .object({
                type: z.literal("pattern"),
                pattern: z.enum(["dots", "grid", "lines", "stars", "waves"]),
                foregroundColor: hexColor,
                backgroundColor: hexColor,
                opacity: z.number().min(0).max(1),
                scale: z.number().min(0.1).max(4),
                layer: z.enum(["background", "midground", "foreground"]).default("background"),
                zIndex: z.number().int().min(0).max(100).default(0),
              })
              .strict(),
            z
              .object({
                type: z.literal("texture"),
                texture: z.enum(["grain", "paper", "canvas", "noise"]),
                baseColor: hexColor,
                opacity: z.number().min(0).max(1),
                scale: z.number().min(0.1).max(4),
                layer: z.enum(["background", "midground", "foreground"]).default("background"),
                zIndex: z.number().int().min(0).max(100).default(0),
              })
              .strict(),
            z
              .object({
                type: z.literal("image"),
                asset: assetReferenceSchema,
                opacity: z.number().min(0).max(1),
                fit: z.enum(["cover", "contain"]),
                layer: z.enum(["background", "midground", "foreground"]).default("background"),
                zIndex: z.number().int().min(0).max(100).default(0),
              })
              .strict(),
          ]),
        )
        .min(2)
        .max(8),
    })
    .strict(),
]);

const viewSchema = z
  .object({ x: normalizedValue, y: normalizedValue, scale: z.number().min(0.5).max(3) })
  .strict();
export const cameraSchema = z
  .object({
    movement: z.enum([
      "static",
      "pan",
      "zoom",
      "tilt",
      "parallax",
      "zoom-in",
      "zoom-out",
      "pan-left",
      "pan-right",
      "pan-up",
      "pan-down",
      "follow",
    ]),
    start: viewSchema,
    end: viewSchema,
    durationMs: z.number().int().min(1).max(10_000),
    delayMs: z.number().int().min(0).max(10_000).default(0),
    easing: z.enum(["linear", "ease", "ease-in", "ease-out", "ease-in-out"]).default("ease-in-out"),
    targetElementId: z.string().trim().min(1).max(50).optional(),
  })
  .strict();
export const transitionSchema = z
  .object({
    type: z.enum(["cut", "fade", "wipe", "slide", "zoom"]),
    durationMs: z.number().int().min(0).max(3_000),
    direction: z.enum(["up", "down", "left", "right"]).optional(),
  })
  .strict();
export const compositionAnimationSchema = z
  .object({ entry: animationSchema, exit: animationSchema })
  .strict();

export const visualContinuitySchema = z
  .object({
    visualStyleId: z.string().trim().min(1).max(50),
    palette: z
      .object({ background: hexColor, foreground: hexColor, primary: hexColor, accent: hexColor })
      .strict(),
    typography: z
      .object({
        heading: z.enum(["sans", "serif", "display", "mono"]),
        body: z.enum(["sans", "serif", "mono"]),
      })
      .strict(),
    illustrationStyle: z.enum([
      "flat-2d",
      "layered-2-5d",
      "isometric",
      "editorial",
      "cinematic",
      "line-art",
      "mixed",
    ]),
    backgroundStyle: z.enum(["solid", "gradient", "textured", "environmental"]),
    recurringMotifs: z.array(z.string().trim().min(1).max(80)).max(8),
  })
  .strict();

const compositionShape = {
  sceneId: z.string().trim().min(1).max(128),
  schemaVersion: z.enum(["1.0", "1.1"]),
  duration: z.number().int().min(1).max(60),
  aspectRatio: z.enum(["9:16", "16:9", "1:1"]),
  templateId: z.string().trim().min(1).max(60),
  templateConfig: visualTemplateConfigSchema,
  background: backgroundSchema,
  elements: z.array(visualElementSchema).min(1).max(30),
  animation: compositionAnimationSchema,
  camera: cameraSchema,
  transition: transitionSchema,
  selectionRationale: z.string().trim().min(8).max(300),
};

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function addIssue(ctx, path, message) {
  ctx.addIssue({ code: "custom", path, message });
}

function validateCompositionGeometry(value, ctx) {
  const compositionMs = value.duration * 1_000;
  const elementIds = new Set(value.elements.map(({ id }) => id));
  const staggerGroups = new Map();
  const fontScale = { xs: 1.2, sm: 1.7, md: 2.2, lg: 2.8, xl: 3.5, "2xl": 4.5, "3xl": 5.6 };

  for (const item of value.elements) {
    const { x, y } = item.position;
    const { width, height } = item.dimensions;
    if (x - width / 2 < 0 || x + width / 2 > 100 || y - height / 2 < 0 || y + height / 2 > 100) {
      addIssue(
        ctx,
        ["elements", item.id, "position"],
        "Element bounds must stay inside the 0–100 canvas.",
      );
    }
    if (item.type === "text") {
      const size = fontScale[item.style.size];
      const charsPerLine = Math.max(1, Math.floor(width / (size * 0.52)));
      const lines = item.content
        .split("\n")
        .reduce((count, line) => count + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
      const maxLines = Math.max(1, Math.floor(height / (size * 1.35)));
      if (lines > maxLines) {
        addIssue(
          ctx,
          ["elements", item.id, "content"],
          "Text may overflow its configured width and height; shorten it or enlarge the text box.",
        );
      }
      if (
        item.style.emphasisWords?.some(
          (word) => !item.content.toLocaleLowerCase().includes(word.toLocaleLowerCase()),
        )
      ) {
        addIssue(
          ctx,
          ["elements", item.id, "style", "emphasisWords"],
          "Emphasis words must appear in the text content.",
        );
      }
    }
    const animation = item.animation;
    if (animation?.type === "stagger" && animation.groupId) {
      staggerGroups.set(animation.groupId, (staggerGroups.get(animation.groupId) ?? 0) + 1);
    }
    if (
      animation &&
      animation.type !== "none" &&
      animation.delayMs + animation.durationMs > compositionMs
    ) {
      addIssue(
        ctx,
        ["elements", item.id, "animation"],
        "Animation timing must fit inside the scene duration.",
      );
    }
    if (
      animation?.type === "camera-zoom" &&
      Math.abs(animation.fromScale - animation.toScale) < 0.001
    ) {
      addIssue(ctx, ["elements", item.id, "animation"], "Camera zoom animation must change scale.");
    }
    if (
      animation?.type === "camera-pan" &&
      Math.abs(animation.from.x - animation.to.x) < 0.001 &&
      Math.abs(animation.from.y - animation.to.y) < 0.001
    ) {
      addIssue(
        ctx,
        ["elements", item.id, "animation"],
        "Camera pan animation must change position.",
      );
    }
    if (
      animation?.type === "orbit" &&
      (animation.center.x - animation.radius - item.dimensions.width / 2 < 0 ||
        animation.center.x + animation.radius + item.dimensions.width / 2 > 100 ||
        animation.center.y - animation.radius - item.dimensions.height / 2 < 0 ||
        animation.center.y + animation.radius + item.dimensions.height / 2 > 100)
    ) {
      addIssue(
        ctx,
        ["elements", item.id, "animation", "radius"],
        "Orbit path must stay inside the canvas.",
      );
    }
    if (item.type === "diagram") {
      const nodeIds = new Set(item.nodes.map(({ id }) => id));
      if (nodeIds.size !== item.nodes.length)
        addIssue(ctx, ["elements", item.id, "nodes"], "Diagram node IDs must be unique.");
      item.edges.forEach((edge, index) => {
        if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to))
          addIssue(
            ctx,
            ["elements", item.id, "edges", index],
            "Diagram edges must connect existing nodes.",
          );
      });
    }
    if (item.type === "map") {
      const locationLabels = new Set(item.locations.map(({ label }) => label));
      item.routes.forEach((route, index) => {
        if (!locationLabels.has(route.from) || !locationLabels.has(route.to))
          addIssue(
            ctx,
            ["elements", item.id, "routes", index],
            "Map routes must connect configured locations.",
          );
      });
    }
    if (
      value.schemaVersion === "1.1" &&
      ["image", "background"].includes(item.type) &&
      !("status" in item.asset)
    ) {
      addIssue(
        ctx,
        ["elements", item.id, "asset"],
        "New compositions must mark assets as unresolved, provider-identified, or stored.",
      );
    }
  }
  if (
    value.schemaVersion === "1.1" &&
    value.background.type === "image" &&
    !("status" in value.background.asset)
  ) {
    addIssue(
      ctx,
      ["background", "asset"],
      "New composition backgrounds must identify whether the image is unresolved, provider-identified, or stored.",
    );
  }
  if (value.schemaVersion === "1.1" && value.background.type === "layered") {
    value.background.layers.forEach((layer, index) => {
      if (layer.type === "image" && !("status" in layer.asset)) {
        addIssue(
          ctx,
          ["background", "layers", index, "asset"],
          "Image layers must explicitly identify unresolved, provider-identified, or stored assets.",
        );
      }
    });
  }

  for (const item of value.elements) {
    const animation = item.animation;
    if (animation?.type === "stagger" && animation.groupId) {
      const groupSize = staggerGroups.get(animation.groupId) ?? 1;
      if (
        animation.delayMs + animation.durationMs + animation.intervalMs * (groupSize - 1) >
        compositionMs
      ) {
        addIssue(
          ctx,
          ["elements", item.id, "animation"],
          "Staggered animation sequence must fit inside the scene duration.",
        );
      }
    }
  }
  for (const [name, animation] of Object.entries(value.animation)) {
    if (animation.type !== "none" && animation.delayMs + animation.durationMs > compositionMs) {
      addIssue(
        ctx,
        ["animation", name],
        "Composition animation timing must fit inside the scene duration.",
      );
    }
  }
  if (value.camera.delayMs + value.camera.durationMs > compositionMs)
    addIssue(ctx, ["camera"], "Camera movement timing must fit inside the scene duration.");
  if (value.transition.durationMs > compositionMs)
    addIssue(
      ctx,
      ["transition", "durationMs"],
      "Transition duration must fit inside the scene duration.",
    );

  if (value.schemaVersion === "1.1") {
    const { movement, start, end, targetElementId } = value.camera;
    const same = (a, b) => Math.abs(a - b) < 0.001;
    if (["pan", "zoom", "tilt", "parallax"].includes(movement)) {
      addIssue(
        ctx,
        ["camera", "movement"],
        "Use a directional pan or zoom movement in schema 1.1.",
      );
    }
    if (
      movement === "static" &&
      (!same(start.x, end.x) || !same(start.y, end.y) || !same(start.scale, end.scale))
    )
      addIssue(ctx, ["camera"], "Static camera start and end views must match.");
    if (movement === "zoom-in" && end.scale <= start.scale)
      addIssue(ctx, ["camera", "end", "scale"], "Zoom-in must increase camera scale.");
    if (movement === "zoom-out" && end.scale >= start.scale)
      addIssue(ctx, ["camera", "end", "scale"], "Zoom-out must decrease camera scale.");
    const panRules = {
      "pan-left": end.x < start.x,
      "pan-right": end.x > start.x,
      "pan-up": end.y < start.y,
      "pan-down": end.y > start.y,
    };
    if (movement in panRules && !panRules[movement])
      addIssue(
        ctx,
        ["camera", "end"],
        `${movement} must move the camera endpoint in its named direction.`,
      );
    if (
      (movement === "zoom-in" || movement === "zoom-out") &&
      (!same(start.x, end.x) || !same(start.y, end.y))
    )
      addIssue(ctx, ["camera", "end"], "Zoom movement must keep the camera focal point in place.");
    if (movement.startsWith("pan-") && !same(start.scale, end.scale))
      addIssue(ctx, ["camera", "end", "scale"], "Pan movement must keep camera scale constant.");
    if ((movement === "pan-left" || movement === "pan-right") && !same(start.y, end.y))
      addIssue(ctx, ["camera", "end", "y"], "Horizontal pans must keep y constant.");
    if ((movement === "pan-up" || movement === "pan-down") && !same(start.x, end.x))
      addIssue(ctx, ["camera", "end", "x"], "Vertical pans must keep x constant.");
    if (movement === "follow" && (!targetElementId || !elementIds.has(targetElementId)))
      addIssue(
        ctx,
        ["camera", "targetElementId"],
        "Follow camera must target an existing element.",
      );
    if (movement !== "follow" && targetElementId)
      addIssue(
        ctx,
        ["camera", "targetElementId"],
        "Only a follow camera may specify targetElementId.",
      );
    if (["wipe", "slide"].includes(value.transition.type) && !value.transition.direction) {
      addIssue(ctx, ["transition", "direction"], "Wipe and slide transitions require a direction.");
    }
  }
}

function validateTemplateRoles(value, ctx) {
  if (value.schemaVersion !== "1.1" || !templateElementBuilderIds.includes(value.templateId))
    return;
  const template = visualTemplateRegistry.get(value.templateId);
  if (!template) return;
  let expected;
  try {
    expected = buildTemplateElements(
      value.templateId,
      value.templateConfig,
      value.visualContinuity.palette,
      value.duration,
      template.defaultAnimation,
    ).map((item) => visualElementSchema.parse(item));
  } catch (error) {
    addIssue(ctx, ["templateConfig"], `Template content could not be compiled: ${error.message}`);
    return;
  }
  const byRole = new Map(
    value.elements
      .filter(({ templateRole }) => templateRole)
      .map((item) => [item.templateRole, item]),
  );
  for (const item of expected) {
    const actual = byRole.get(item.templateRole);
    if (!actual || stableStringify(actual) !== stableStringify(item))
      addIssue(
        ctx,
        ["elements"],
        `Missing or mismatched template-owned element: ${item.templateRole}.`,
      );
  }
  const expectedRoles = new Set(expected.map(({ templateRole }) => templateRole));
  for (const role of byRole.keys())
    if (!expectedRoles.has(role))
      addIssue(ctx, ["elements"], `Unknown template-owned element role: ${role}.`);
}

function validateTemplateAndElements(value, ctx) {
  const template = visualTemplateRegistry.get(value.templateId);
  if (!template) {
    ctx.addIssue({
      code: "custom",
      path: ["templateId"],
      message: `Unsupported visual template: ${value.templateId}`,
    });
    return;
  }
  const config = template.configurationSchema.safeParse(value.templateConfig);
  if (!config.success) {
    for (const issue of config.error.issues) {
      ctx.addIssue({
        code: "custom",
        path: ["templateConfig", ...issue.path],
        message: issue.message,
      });
    }
  }
  const supported = new Set(template.elementTypes);
  value.elements.forEach((item, index) => {
    if (!supported.has(item.type)) {
      ctx.addIssue({
        code: "custom",
        path: ["elements", index, "type"],
        message: `${item.type} is not supported by ${template.id}.`,
      });
    }
  });
  if (new Set(value.elements.map(({ id }) => id)).size !== value.elements.length) {
    ctx.addIssue({
      code: "custom",
      path: ["elements"],
      message: "Element IDs must be unique within a composition.",
    });
  }
}

export const visualCompositionDraftSchema = z
  .object(compositionShape)
  .strict()
  .superRefine(validateTemplateAndElements);

export const visualCompositionSchema = z
  .object({
    ...compositionShape,
    visualStyleId: z.string().trim().min(1).max(50),
    visualContinuity: visualContinuitySchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    validateTemplateAndElements(value, ctx);
    if (value.schemaVersion === "1.1") {
      validateTemplateRoles(value, ctx);
      validateCompositionGeometry(value, ctx);
    }
    if (!getVisualStyle(value.visualStyleId)) {
      ctx.addIssue({
        code: "custom",
        path: ["visualStyleId"],
        message: `Unsupported visual style: ${value.visualStyleId}`,
      });
    }
    if (!getVisualStyle(value.visualContinuity.visualStyleId)) {
      ctx.addIssue({
        code: "custom",
        path: ["visualContinuity", "visualStyleId"],
        message: `Unsupported visual style: ${value.visualContinuity.visualStyleId}`,
      });
    }
    if (value.visualContinuity.visualStyleId !== value.visualStyleId) {
      ctx.addIssue({
        code: "custom",
        path: ["visualContinuity", "visualStyleId"],
        message: "Composition and continuity style IDs must match.",
      });
    }
    if (value.schemaVersion === "1.1") {
      const backgroundTypeStyle = {
        solid: "solid",
        gradient: "gradient",
        texture: "textured",
        pattern: "textured",
        illustration: "environmental",
        image: "environmental",
      }[value.background.type];
      if (
        backgroundTypeStyle &&
        backgroundTypeStyle !== value.visualContinuity.backgroundStyle &&
        value.background.type !== "layered"
      ) {
        addIssue(
          ctx,
          ["background"],
          `Background type should match the ${value.visualContinuity.backgroundStyle} visual style.`,
        );
      }
      if (value.background.type === "layered") {
        const firstLayerStyle = {
          solid: "solid",
          gradient: "gradient",
          texture: "textured",
          pattern: "textured",
          image: "environmental",
        }[value.background.layers[0]?.type];
        if (firstLayerStyle && firstLayerStyle !== value.visualContinuity.backgroundStyle) {
          addIssue(
            ctx,
            ["background", "layers", 0],
            `The base layer should match the ${value.visualContinuity.backgroundStyle} visual style.`,
          );
        }
      }
    }
  });

/** A complete versioned composition for one script scene. */
/** @typedef {z.infer<typeof visualCompositionSchema>} VisualComposition */

export const visualPlanResponseSchema = z
  .object({
    visualStyleId: z.string().trim().min(1).max(50),
    visualContinuity: visualContinuitySchema,
    compositions: z
      .array(
        z
          .object({
            ...compositionShape,
            selectionRationale: z.string().trim().min(8).max(1_200),
            elements: z.array(visualElementSchema).max(30),
          })
          .strict(),
      )
      .min(1)
      .max(12),
  })
  .strict();

export function validateCompositionForStorage(value) {
  return visualCompositionSchema.parse(value);
}

export function defaultContinuity(visualStyleId) {
  const style = getVisualStyle(visualStyleId);
  if (!style) throw new Error(`Unknown visual style: ${visualStyleId}`);
  return {
    visualStyleId,
    palette: style.defaultPalette,
    typography: { heading: "sans", body: "sans" },
    illustrationStyle: "flat-2d",
    backgroundStyle: style.backgroundStyle ?? "solid",
    recurringMotifs: [],
  };
}
