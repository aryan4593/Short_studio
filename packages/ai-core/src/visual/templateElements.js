const clampDuration = (duration) => Math.max(1, Math.min(1_200, duration * 1_000));

function textElement({
  id,
  role,
  content,
  x = 50,
  y = 50,
  width = 82,
  height = 14,
  color,
  size = "lg",
  weight = "semibold",
  fontRole = "body",
  animation = { type: "none" },
  emphasisWords,
}) {
  return {
    id,
    templateRole: role,
    type: "text",
    content,
    position: { x, y },
    dimensions: { width, height },
    layer: "foreground",
    style: {
      color,
      fontRole,
      size,
      weight,
      align: "center",
      ...(emphasisWords ? { emphasisWords } : {}),
    },
    animation,
    zIndex: 30,
  };
}

function shapeElement({
  id,
  role,
  shape = "rectangle",
  x,
  y,
  width,
  height,
  fill,
  zIndex = 10,
  animation = { type: "fade", durationMs: 350, delayMs: 0 },
}) {
  return {
    id,
    templateRole: role,
    type: "shape",
    shape,
    position: { x, y },
    dimensions: { width, height },
    layer: "background",
    style: { fill, opacity: 0.18, strokeWidth: 0 },
    animation,
    zIndex,
  };
}

function labelColor(palette) {
  return palette.foreground;
}

/**
 * Compiles templateConfig into the template-owned, renderer-ready visual elements.
 * Models may add supporting elements, but these elements remain the source of truth
 * for all configured template content and layout.
 */
export function buildTemplateElements(
  templateId,
  config,
  palette,
  sceneDuration,
  defaultAnimation,
) {
  const ink = labelColor(palette);
  const durationMs = clampDuration(sceneDuration);
  const primaryAnimation = (overrides = {}) => ({
    ...defaultAnimation,
    durationMs: Math.min(defaultAnimation.durationMs ?? 500, durationMs),
    delayMs: defaultAnimation.delayMs ?? 0,
    ...overrides,
  });
  const reveal = primaryAnimation();
  const fade = { type: "fade", durationMs: Math.min(durationMs, 500), delayMs: 0 };
  const staggered = (index) => ({
    type: "stagger",
    groupId: "template-sequence",
    intervalMs: 90,
    durationMs: Math.min(durationMs, 500),
    delayMs: index * 90,
  });

  switch (templateId) {
    case "TitleReveal":
      return [
        ...(config.overline
          ? [
              textElement({
                id: "template-overline",
                role: "overline",
                content: config.overline,
                y: 22,
                height: 7,
                color: palette.accent,
                size: "sm",
                weight: "bold",
              }),
            ]
          : []),
        textElement({
          id: "template-title",
          role: "title",
          content: config.title,
          y: 43,
          width: 88,
          height: 25,
          color: ink,
          size: config.title.length > 28 ? "xl" : "2xl",
          weight: "bold",
          fontRole: "heading",
          animation: reveal,
        }),
        ...(config.subtitle
          ? [
              textElement({
                id: "template-subtitle",
                role: "subtitle",
                content: config.subtitle,
                y: 68,
                width: 82,
                height: 16,
                color: palette.primary,
                size: "md",
              }),
            ]
          : []),
      ];
    case "KineticText":
      return [
        textElement({
          id: "template-phrase",
          role: "phrase",
          content: config.text,
          y: 48,
          width: 88,
          height: 26,
          color: ink,
          size: "2xl",
          weight: "bold",
          fontRole: "display",
          animation: primaryAnimation(),
          ...(config.emphasisWords?.length ? { emphasisWords: config.emphasisWords } : {}),
        }),
      ];
    case "NumberCounter": {
      const formatted = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(
        config.value,
      );
      const value = `${config.prefix ?? ""}${formatted}${config.unit ?? ""}`;
      return [
        textElement({
          id: "template-counter-value",
          role: "value",
          content: value,
          y: 43,
          height: 23,
          color: palette.primary,
          size: "3xl",
          weight: "bold",
          fontRole: "display",
          animation: primaryAnimation({ from: 0, to: config.value }),
        }),
        textElement({
          id: "template-counter-label",
          role: "label",
          content: config.label,
          y: 66,
          width: 86,
          height: 14,
          color: ink,
          size: "md",
        }),
      ];
    }
    case "Timeline":
      return [
        {
          id: "template-timeline",
          templateRole: "timeline",
          type: "diagram",
          diagramType: "timeline",
          nodes: config.events.map((event, index) => {
            const detail = [event.date, event.description].filter(Boolean).join(" · ");
            return {
              id: `event-${index + 1}`,
              label: event.label,
              ...(detail ? { detail } : {}),
            };
          }),
          edges: config.events.slice(1).map((_, index) => ({
            from: `event-${index + 1}`,
            to: `event-${index + 2}`,
          })),
          layout: "timeline-horizontal",
          style: { nodeColor: palette.primary, edgeColor: palette.accent, labelColor: ink },
          position: { x: 50, y: 50 },
          dimensions: { width: 92, height: 36 },
          layer: "midground",
          animation: primaryAnimation(),
          zIndex: 20,
        },
      ];
    case "Comparison": {
      const left = config.leftPoints ?? [];
      const right = config.rightPoints ?? [];
      const pointElements = (points, side, x, color) =>
        points.map((point, index) =>
          textElement({
            id: `template-${side}-point-${index + 1}`,
            role: `${side}-point-${index + 1}`,
            content: point,
            x,
            y: 46 + index * 9,
            width: 39,
            height: 8,
            color,
            size: "sm",
            animation: staggered(index),
          }),
        );
      return [
        shapeElement({
          id: "template-left-panel",
          role: "left-panel",
          x: 27,
          y: 50,
          width: 43,
          height: 60,
          fill: palette.primary,
          zIndex: 5,
          animation: primaryAnimation(),
        }),
        shapeElement({
          id: "template-right-panel",
          role: "right-panel",
          x: 73,
          y: 50,
          width: 43,
          height: 60,
          fill: palette.accent,
          zIndex: 5,
          animation: primaryAnimation(),
        }),
        textElement({
          id: "template-left-label",
          role: "left-label",
          content: config.leftLabel,
          x: 27,
          y: 29,
          width: 42,
          height: 11,
          color: ink,
          size: "md",
          weight: "bold",
          animation: primaryAnimation(),
        }),
        textElement({
          id: "template-right-label",
          role: "right-label",
          content: config.rightLabel,
          x: 73,
          y: 29,
          width: 42,
          height: 11,
          color: ink,
          size: "md",
          weight: "bold",
          animation: primaryAnimation(),
        }),
        ...pointElements(left, "left", 27, ink),
        ...pointElements(right, "right", 73, ink),
      ];
    }
    case "ProcessFlow":
      return [
        {
          id: "template-process-flow",
          templateRole: "process-flow",
          type: "diagram",
          diagramType: "flow",
          nodes: config.steps.map((step, index) => ({
            id: `step-${index + 1}`,
            label: step.label,
            ...(step.description ? { detail: step.description } : {}),
          })),
          edges: config.steps.slice(1).map((_, index) => ({
            from: `step-${index + 1}`,
            to: `step-${index + 2}`,
            label: "next",
          })),
          layout: "flow-connected-stages",
          style: { nodeColor: palette.primary, edgeColor: palette.accent, labelColor: ink },
          position: { x: 50, y: 50 },
          dimensions: { width: 92, height: 44 },
          layer: "midground",
          animation: primaryAnimation(),
          zIndex: 20,
        },
      ];
    case "MapAnimation":
      return [
        textElement({
          id: "template-map-region",
          role: "region",
          content: config.region,
          y: 20,
          width: 88,
          height: 10,
          color: ink,
          size: "lg",
          fontRole: "heading",
        }),
        {
          id: "template-map",
          templateRole: "map",
          type: "map",
          region: config.region,
          locations: config.locations,
          routes: config.paths ?? [],
          style: {
            landColor: palette.primary,
            waterColor: palette.background,
            markerColor: palette.accent,
          },
          position: { x: 50, y: 55 },
          dimensions: { width: 92, height: 62 },
          layer: "midground",
          animation: primaryAnimation(),
          zIndex: 20,
        },
      ];
    case "DeviceMockup":
      return [
        {
          id: "template-device",
          templateRole: "device",
          type: "device",
          deviceType: config.deviceType,
          screen: {
            title: config.screenTitle,
            text: config.screenText ?? "",
            ...(config.actions?.length ? { actions: config.actions } : {}),
          },
          style: { frameColor: palette.foreground, screenColor: palette.background },
          position: { x: 50, y: 50 },
          dimensions: { width: 62, height: 68 },
          layer: "midground",
          animation: primaryAnimation({ from: 0.85 }),
          zIndex: 20,
        },
      ];
    case "Diagram":
      return [
        {
          id: "template-diagram",
          templateRole: "diagram",
          type: "diagram",
          diagramType: config.diagramType,
          nodes: config.nodes,
          edges: config.edges ?? [],
          layout: config.diagramType === "cycle" ? "cycle" : "auto",
          style: { nodeColor: palette.primary, edgeColor: palette.accent, labelColor: ink },
          position: { x: 50, y: 50 },
          dimensions: { width: 90, height: 58 },
          layer: "midground",
          animation: primaryAnimation(),
          zIndex: 20,
        },
      ];
    case "IconAnimation":
      return [
        {
          id: "template-icon",
          templateRole: "icon",
          type: "icon",
          iconName: config.iconName,
          ...(config.label ? { label: config.label } : {}),
          style: { color: palette.primary, size: 112, strokeWidth: 2 },
          position: { x: 50, y: 46 },
          dimensions: { width: 42, height: 34 },
          layer: "midground",
          animation: primaryAnimation({ from: 0.75 }),
          zIndex: 20,
        },
        ...(config.label
          ? [
              textElement({
                id: "template-icon-label",
                role: "icon-label",
                content: config.label,
                y: 76,
                width: 86,
                height: 12,
                color: ink,
                size: "md",
              }),
            ]
          : []),
      ];
    case "QuoteReveal":
      return [
        shapeElement({
          id: "template-quote-panel",
          role: "quote-panel",
          shape: "rectangle",
          x: 50,
          y: 51,
          width: 88,
          height: 54,
          fill: palette.primary,
          zIndex: 5,
          animation: primaryAnimation(),
        }),
        textElement({
          id: "template-quote",
          role: "quote",
          content: `“${config.quote}”`,
          y: 48,
          width: 78,
          height: 34,
          color: ink,
          size: "xl",
          fontRole: "heading",
          animation: reveal,
        }),
        ...(config.attribution
          ? [
              textElement({
                id: "template-attribution",
                role: "attribution",
                content: config.attribution,
                y: 76,
                height: 9,
                color: palette.accent,
                size: "sm",
              }),
            ]
          : []),
      ];
    case "ClosingCTA":
      return [
        textElement({
          id: "template-closing-message",
          role: "message",
          content: config.message,
          y: 44,
          width: 88,
          height: 24,
          color: ink,
          size: "2xl",
          weight: "bold",
          fontRole: "heading",
          animation: reveal,
        }),
        ...(config.prompt
          ? [
              textElement({
                id: "template-closing-prompt",
                role: "prompt",
                content: config.prompt,
                y: 70,
                width: 84,
                height: 13,
                color: palette.primary,
                size: "md",
                animation: fade,
              }),
            ]
          : []),
      ];
    default:
      throw new Error(`No deterministic element builder registered for template: ${templateId}`);
  }
}

export const templateElementBuilderIds = Object.freeze([
  "TitleReveal",
  "KineticText",
  "NumberCounter",
  "Timeline",
  "Comparison",
  "ProcessFlow",
  "MapAnimation",
  "DeviceMockup",
  "Diagram",
  "IconAnimation",
  "QuoteReveal",
  "ClosingCTA",
]);
