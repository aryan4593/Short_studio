import { z } from "zod";
import {
  getVisualStyle,
  visualTemplateConfigSchema,
  visualTemplateRegistry,
} from "./registries.js";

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
      type: z.literal("scale"),
      ...durationFields,
      from: z.number().min(0.1).max(2).default(0.8),
    })
    .strict(),
  z.object({ type: z.literal("typewriter"), ...durationFields }).strict(),
  z.object({ type: z.literal("count-up"), ...durationFields }).strict(),
  z.object({ type: z.literal("draw"), ...durationFields }).strict(),
  z
    .object({
      type: z.literal("pulse"),
      ...durationFields,
      repeats: z.number().int().min(1).max(5).default(1),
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
      direction: z.enum(["up", "down", "left", "right"]).default("up"),
    })
    .strict(),
  z
    .object({
      type: z.literal("parallax"),
      ...durationFields,
      strength: z.number().min(0).max(1).default(0.2),
    })
    .strict(),
  z.object({ type: z.literal("pop"), ...durationFields }).strict(),
]);

const textStyleSchema = z
  .object({
    color: hexColor,
    fontRole: z.enum(["heading", "body", "display", "mono"]),
    size: z.enum(["xs", "sm", "md", "lg", "xl", "2xl", "3xl"]),
    weight: z.enum(["regular", "medium", "semibold", "bold"]),
    align: z.enum(["left", "center", "right"]).default("center"),
    backgroundColor: hexColor.optional(),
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
    detail: z.string().trim().max(160).optional(),
  })
  .strict();
const diagramEdgeSchema = z
  .object({
    from: z.string().trim().min(1).max(40),
    to: z.string().trim().min(1).max(40),
    label: z.string().trim().max(80).optional(),
  })
  .strict();
const baseElement = {
  id: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,50}$/u),
  position: positionSchema,
  dimensions: dimensionsSchema,
  zIndex: z.number().int().min(0).max(100),
  animation: animationSchema.optional(),
};
const element = (type, fields) =>
  z.object({ ...baseElement, type: z.literal(type), ...fields }).strict();

export const visualElementSchema = z.discriminatedUnion("type", [
  element("text", { content: z.string().trim().min(1).max(500), style: textStyleSchema }),
  element("image", {
    asset: z
      .object({
        description: z.string().trim().min(3).max(300),
        assetId: z.string().trim().min(1).max(128).optional(),
      })
      .strict(),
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
    shape: z.enum(["rectangle", "circle", "line", "arrow", "callout", "star"]),
    label: z.string().trim().max(120).optional(),
    style: shapeStyleSchema,
  }),
  element("diagram", {
    diagramType: z.enum(["flow", "cycle", "hierarchy", "venn", "network", "labeled-object"]),
    nodes: z.array(diagramNodeSchema).min(2).max(12),
    edges: z.array(diagramEdgeSchema).max(20),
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
      })
      .strict(),
    style: z.object({ frameColor: hexColor, screenColor: hexColor }).strict(),
  }),
  element("background", {
    asset: z
      .object({
        description: z.string().trim().min(3).max(300),
        assetId: z.string().trim().min(1).max(128).optional(),
      })
      .strict(),
    style: z
      .object({ opacity: z.number().min(0).max(1), fit: z.enum(["cover", "contain"]) })
      .strict(),
  }),
]);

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
]);

const viewSchema = z
  .object({ x: normalizedValue, y: normalizedValue, scale: z.number().min(0.5).max(3) })
  .strict();
export const cameraSchema = z
  .object({
    movement: z.enum(["static", "pan", "zoom", "tilt", "parallax"]),
    start: viewSchema,
    end: viewSchema,
    durationMs: z.number().int().min(1).max(10_000),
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
  schemaVersion: z.literal("1.0"),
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
  });

/** A complete versioned composition for one script scene. */
/** @typedef {z.infer<typeof visualCompositionSchema>} VisualComposition */

export const visualPlanResponseSchema = z
  .object({
    visualStyleId: z.string().trim().min(1).max(50),
    visualContinuity: visualContinuitySchema,
    compositions: z.array(z.object(compositionShape).strict()).min(1).max(12),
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
    backgroundStyle: "solid",
    recurringMotifs: [],
  };
}
