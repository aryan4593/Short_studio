import { z } from "zod";

export const visualElementTypes = [
  "text",
  "image",
  "icon",
  "shape",
  "diagram",
  "chart",
  "map",
  "device",
  "background",
];

export const visualAnimationTypes = [
  "none",
  "fade",
  "slide",
  "slide-in",
  "scale",
  "scale-in",
  "rotate",
  "typewriter",
  "count-up",
  "counter",
  "draw",
  "draw-line",
  "pulse",
  "orbit",
  "float",
  "reveal",
  "stagger",
  "parallax",
  "pop",
  "camera-zoom",
  "camera-pan",
];

const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/u);
const textSchema = z.string().trim().min(1).max(300);
const mapRouteLabel = z.string().trim().min(1).max(80);
const stringList = z.array(z.string().trim().min(1).max(120)).max(12);
const comparisonPoints = z.array(z.string().trim().min(1).max(120)).max(4);
const timelineEventSchema = z
  .object({
    label: z.string().trim().min(1).max(80),
    date: z.string().trim().max(40).optional(),
    description: z.string().trim().max(160).optional(),
  })
  .strict();
const processStepSchema = z
  .object({
    label: z.string().trim().min(1).max(80),
    description: z.string().trim().max(160).optional(),
  })
  .strict();
const locationSchema = z
  .object({
    label: z.string().trim().min(1).max(80),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  })
  .strict();
const diagramNodeSchema = z
  .object({ id: z.string().trim().min(1).max(40), label: z.string().trim().min(1).max(80) })
  .strict();
const diagramEdgeSchema = z
  .object({
    from: z.string().trim().min(1).max(40),
    to: z.string().trim().min(1).max(40),
    label: z.string().trim().max(60).optional(),
  })
  .strict();

const visualConfigFields = {
  title: textSchema,
  subtitle: z.string().trim().max(180),
  overline: z.string().trim().max(80),
  text: z.string().trim().min(1).max(500),
  emphasisWords: stringList,
  value: z.number().finite(),
  unit: z.string().trim().max(30),
  prefix: z.string().trim().max(15),
  label: textSchema,
  events: z.array(timelineEventSchema).min(2).max(8),
  leftLabel: textSchema,
  rightLabel: textSchema,
  leftPoints: comparisonPoints,
  rightPoints: comparisonPoints,
  steps: z.array(processStepSchema).min(2).max(8),
  region: mapRouteLabel,
  locations: z.array(locationSchema).min(1).max(12),
  paths: z.array(z.object({ from: mapRouteLabel, to: mapRouteLabel }).strict()).max(12),
  deviceType: z.enum(["phone", "tablet", "laptop", "desktop"]),
  screenTitle: z.string().trim().max(100),
  screenText: z.string().trim().max(300),
  actions: z.array(z.string().trim().min(1).max(50)).max(3),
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
  iconName: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]{1,50}$/u),
  quote: z.string().trim().min(1).max(500),
  attribution: z.string().trim().max(120),
  message: textSchema,
  prompt: z.string().trim().max(160),
};

export const visualTemplateConfigSchema = z
  .object(
    Object.fromEntries(
      Object.entries(visualConfigFields).map(([key, schema]) => [key, schema.optional()]),
    ),
  )
  .strict();

const templateDefinitions = [
  {
    id: "TitleReveal",
    category: "typography",
    description: "Reveal a topic title with a short supporting line.",
    elementTypes: ["text", "shape", "background", "icon", "image"],
    requiredConfig: ["title"],
    optionalConfig: ["subtitle", "overline"],
    defaultAnimation: { type: "reveal", direction: "up", durationMs: 500, delayMs: 0 },
  },
  {
    id: "KineticText",
    category: "typography",
    description: "Emphasize a short phrase with timed, readable typography.",
    elementTypes: ["text", "shape", "background"],
    requiredConfig: ["text"],
    optionalConfig: ["emphasisWords"],
    defaultAnimation: { type: "typewriter", durationMs: 900, delayMs: 0 },
  },
  {
    id: "NumberCounter",
    category: "data",
    description: "Make a meaningful number easy to compare or remember.",
    elementTypes: ["text", "chart", "shape", "image", "icon", "background"],
    requiredConfig: ["value", "label"],
    optionalConfig: ["unit", "prefix"],
    defaultAnimation: { type: "counter", from: 0, to: 0, durationMs: 900, delayMs: 0 },
  },
  {
    id: "Timeline",
    category: "narrative",
    description: "Show meaningful events in chronological order.",
    elementTypes: ["text", "shape", "diagram", "background"],
    requiredConfig: ["events"],
    optionalConfig: [],
    defaultAnimation: { type: "draw-line", durationMs: 800, delayMs: 0 },
  },
  {
    id: "Comparison",
    category: "narrative",
    description: "Compare two states, choices, or ideas side by side.",
    elementTypes: ["text", "shape", "image", "icon", "background"],
    requiredConfig: ["leftLabel", "rightLabel"],
    optionalConfig: ["leftPoints", "rightPoints"],
    defaultAnimation: {
      type: "slide-in",
      durationMs: 500,
      delayMs: 0,
      direction: "right",
      distance: 12,
    },
  },
  {
    id: "ProcessFlow",
    category: "diagrams",
    description: "Explain a process with a small ordered set of steps.",
    elementTypes: ["text", "shape", "diagram", "icon", "background"],
    requiredConfig: ["steps"],
    optionalConfig: [],
    defaultAnimation: { type: "draw-line", durationMs: 700, delayMs: 0 },
  },
  {
    id: "MapAnimation",
    category: "geography",
    description: "Locate places or trace a route on a simplified map.",
    elementTypes: ["map", "text", "icon", "shape", "background"],
    requiredConfig: ["region", "locations"],
    optionalConfig: ["paths"],
    defaultAnimation: { type: "reveal", direction: "up", durationMs: 700, delayMs: 0 },
  },
  {
    id: "DeviceMockup",
    category: "devices",
    description: "Illustrate a relevant interaction on a device screen.",
    elementTypes: ["device", "text", "icon", "shape", "background"],
    requiredConfig: ["deviceType", "screenTitle"],
    optionalConfig: ["screenText", "actions"],
    defaultAnimation: { type: "scale-in", from: 0.8, durationMs: 500, delayMs: 0 },
  },
  {
    id: "Diagram",
    category: "diagrams",
    description: "Clarify a relationship or system with labeled nodes.",
    elementTypes: ["diagram", "text", "shape", "icon", "background"],
    requiredConfig: ["diagramType", "nodes"],
    optionalConfig: ["edges"],
    defaultAnimation: { type: "draw-line", durationMs: 800, delayMs: 0 },
  },
  {
    id: "IconAnimation",
    category: "illustration",
    description: "Give one important object or concept a clear visual beat.",
    elementTypes: ["icon", "text", "shape", "background", "image"],
    requiredConfig: ["iconName"],
    optionalConfig: ["label"],
    defaultAnimation: { type: "scale-in", from: 0.75, durationMs: 500, delayMs: 0 },
  },
  {
    id: "QuoteReveal",
    category: "typography",
    description: "Present a relevant quotation and attribution with readable pacing.",
    elementTypes: ["text", "shape", "background", "image"],
    requiredConfig: ["quote"],
    optionalConfig: ["attribution"],
    defaultAnimation: { type: "reveal", direction: "up", durationMs: 600, delayMs: 0 },
  },
  {
    id: "ClosingCTA",
    category: "closing",
    description: "End with the script's takeaway or a concise viewer action.",
    elementTypes: ["text", "icon", "shape", "background"],
    requiredConfig: ["message"],
    optionalConfig: ["prompt"],
    defaultAnimation: { type: "reveal", direction: "up", durationMs: 500, delayMs: 0 },
  },
];

/** @typedef {{id: string, category: string, description: string, elementTypes: string[], requiredConfig: string[], optionalConfig: string[], defaultAnimation: Record<string, unknown>, configurationSchema: import('zod').ZodObject}} VisualTemplate */

function makeTemplate(definition) {
  const configurationSchema = z
    .object(
      Object.fromEntries(
        [...definition.requiredConfig, ...definition.optionalConfig].map((key) => [
          key,
          definition.requiredConfig.includes(key)
            ? visualConfigFields[key]
            : visualConfigFields[key].optional(),
        ]),
      ),
    )
    .strict();
  return { ...definition, configurationSchema };
}

/** Mutable registry that validates additions and supports new categories without planner edits. */
export function createTemplateRegistry(templates = templateDefinitions.map(makeTemplate)) {
  const entries = new Map();
  for (const template of templates) registerTemplate(template);

  function registerTemplate(template) {
    const parsed = z
      .object({
        id: z
          .string()
          .trim()
          .regex(/^[A-Z][A-Za-z0-9]{1,49}$/u),
        category: z.string().trim().min(2).max(40),
        description: z.string().trim().min(8).max(240),
        elementTypes: z.array(z.enum(visualElementTypes)).min(1),
        requiredConfig: z.array(z.string()),
        optionalConfig: z.array(z.string()),
        defaultAnimation: z.record(z.string(), z.unknown()),
        configurationSchema: z.custom((value) => value instanceof z.ZodObject),
      })
      .strict()
      .parse(template);
    if (entries.has(parsed.id)) throw new Error(`Visual template already registered: ${parsed.id}`);
    const allowed = new Set(Object.keys(visualConfigFields));
    for (const key of [...parsed.requiredConfig, ...parsed.optionalConfig]) {
      if (!allowed.has(key)) throw new Error(`Unknown visual template config field: ${key}`);
    }
    entries.set(parsed.id, parsed);
    return parsed;
  }

  return Object.freeze({
    register: registerTemplate,
    get: (id) => entries.get(id),
    list: () => [...entries.values()],
    categories: () => [...new Set([...entries.values()].map(({ category }) => category))].sort(),
  });
}

export const visualTemplateRegistry = createTemplateRegistry();

export const visualStyles = [
  {
    id: "modern-dark-technology",
    description:
      "Dark high-contrast surfaces with restrained bright accents; use for technology when relevant.",
    defaultPalette: {
      background: "#101522",
      foreground: "#F5F7FF",
      primary: "#6478FF",
      accent: "#3DD6C6",
    },
    backgroundStyle: "gradient",
  },
  {
    id: "minimalist",
    description: "Spacious layouts, few colors, and clear typographic hierarchy.",
    defaultPalette: {
      background: "#F6F4EF",
      foreground: "#242424",
      primary: "#435B52",
      accent: "#D88D55",
    },
    backgroundStyle: "textured",
  },
  {
    id: "cinematic",
    description: "Layered atmosphere, deliberate contrast, and restrained dramatic accents.",
    defaultPalette: {
      background: "#17151B",
      foreground: "#F7F0E8",
      primary: "#B86B52",
      accent: "#D5B66C",
    },
    backgroundStyle: "gradient",
  },
  {
    id: "documentary",
    description: "Grounded editorial visuals with natural colors and clear labels.",
    defaultPalette: {
      background: "#E9E5DB",
      foreground: "#222720",
      primary: "#526B55",
      accent: "#B76E42",
    },
    backgroundStyle: "environmental",
  },
  {
    id: "colorful-educational",
    description: "Friendly, vivid color coding and simple explanatory illustration.",
    defaultPalette: {
      background: "#FFF8E8",
      foreground: "#202438",
      primary: "#5568E8",
      accent: "#F17854",
    },
    backgroundStyle: "gradient",
  },
  {
    id: "clean-corporate",
    description: "Calm, polished layouts with concise labels and balanced color.",
    defaultPalette: {
      background: "#F3F6F8",
      foreground: "#1C2D3A",
      primary: "#287BA1",
      accent: "#E4A84B",
    },
    backgroundStyle: "gradient",
  },
];

const styleMap = new Map(visualStyles.map((style) => [style.id, style]));
export function registerVisualStyle(style) {
  const parsed = z
    .object({
      id: z
        .string()
        .trim()
        .regex(/^[a-z][a-z0-9-]{1,49}$/u),
      description: z.string().trim().min(8).max(240),
      defaultPalette: z
        .object({
          background: hexColorSchema,
          foreground: hexColorSchema,
          primary: hexColorSchema,
          accent: hexColorSchema,
        })
        .strict(),
      backgroundStyle: z.enum(["solid", "gradient", "textured", "environmental"]).optional(),
    })
    .strict()
    .parse(style);
  if (styleMap.has(parsed.id)) throw new Error(`Visual style already registered: ${parsed.id}`);
  styleMap.set(parsed.id, parsed);
  return parsed;
}
export const getVisualStyle = (id) => styleMap.get(id);
export const listVisualStyles = () => [...styleMap.values()];
export const visualStyleIdSchema = z
  .string()
  .refine((id) => styleMap.has(id), "Unknown visual style.");
