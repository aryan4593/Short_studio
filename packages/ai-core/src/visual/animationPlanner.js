import { z } from "zod";

export const canvasSceneAnimationSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    visualSummary: z.string().trim().min(1).max(500),
    renderBody: z.string().trim().min(20).max(24_000),
  })
  .strict();

const DISALLOWED_PATTERNS = [
  { pattern: /\bfetch\s*\(/u, label: "fetch()" },
  { pattern: /\bXMLHttpRequest\b/u, label: "XMLHttpRequest" },
  { pattern: /\bWebSocket\b/u, label: "WebSocket" },
  { pattern: /\bimport\s*\(/u, label: "dynamic import()" },
  { pattern: /\brequire\s*\(/u, label: "require()" },
  { pattern: /\beval\s*\(/u, label: "eval()" },
  { pattern: /\bFunction\s*\(/u, label: "Function()" },
  { pattern: /\blocalStorage\b|\bsessionStorage\b/u, label: "Web Storage" },
  { pattern: /\bdocument\s*\.\s*cookie\b/u, label: "document.cookie" },
  { pattern: /\bwindow\s*\.\s*open\b/u, label: "window.open()" },
  { pattern: /\bprocess\s*\./u, label: "process" },
];

/**
 * Validates that LLM-generated Canvas render code is syntactically valid and contains
 * no network, storage, or dynamic-eval calls.
 * @param {string} renderBody
 */
export function validateCanvasRenderBody(renderBody) {
  const code = String(renderBody ?? "").trim();
  if (code.length < 20) {
    throw new Error("Animation renderBody is too short.");
  }
  for (const { pattern, label } of DISALLOWED_PATTERNS) {
    if (pattern.test(code)) {
      throw new Error(`Disallowed token ${label} inside animation renderBody.`);
    }
  }
  try {
    // Syntax check only; never executed in the Node worker process.
    new Function("ctx", "t", "duration", "width", "height", "helpers", code);
  } catch (error) {
    throw new Error(`Invalid animation syntax: ${error.message}`);
  }
  return code;
}

/**
 * Deterministic animated fallback Canvas body when an LLM fails syntax/runtime repair.
 * @param {{ title?: string, narration?: string, visualDescription?: string }} input
 */
export function buildFallbackCanvasBody({ title = "", narration = "", visualDescription = "" }) {
  const safeTitle = JSON.stringify(String(title || "Explainer").slice(0, 48));
  const safeBody = JSON.stringify(String(visualDescription || narration || "").slice(0, 140));
  return `
const bg = ctx.createLinearGradient(0, 0, 0, height);
bg.addColorStop(0, "#090d16");
bg.addColorStop(1, "#121b33");
ctx.fillStyle = bg;
ctx.fillRect(0, 0, width, height);
helpers.drawGrid(ctx, width, height, 60, "rgba(148, 163, 184, 0.08)");

const intro = helpers.progress(t, 0, Math.min(0.8, duration * 0.35));
ctx.save();
ctx.globalAlpha = intro;
ctx.fillStyle = "#38BDF8";
ctx.font = "700 32px Arial, sans-serif";
ctx.textAlign = "center";
ctx.fillText("CONCEPT VISUAL", width / 2, 260);
ctx.fillStyle = "#F8FAFC";
ctx.font = "700 54px Arial, sans-serif";
helpers.drawWrappedText(ctx, ${safeTitle}, width / 2, 340, 880, 68);
ctx.restore();

const cardAlpha = helpers.progress(t, 0.25, Math.min(1.1, duration * 0.55));
const yOffset = (1 - cardAlpha) * 40;
ctx.save();
ctx.globalAlpha = cardAlpha;
helpers.drawRoundRect(ctx, 90, 480 + yOffset, 900, 420, 28, "rgba(30, 41, 59, 0.85)", "#38BDF8", 3);
ctx.fillStyle = "#E2E8F0";
ctx.font = "600 38px Arial, sans-serif";
ctx.textAlign = "center";
helpers.drawWrappedText(ctx, ${safeBody}, width / 2, 610 + yOffset, 780, 54);
ctx.restore();

const barRatio = helpers.clamp(t / Math.max(0.1, duration), 0, 1);
helpers.drawRoundRect(ctx, 140, 1020, 800, 14, 7, "rgba(255,255,255,0.12)", null, 0);
helpers.drawRoundRect(ctx, 140, 1020, Math.max(14, 800 * barRatio), 14, 7, "#38BDF8", null, 0);
`.trim();
}

function buildAnimationSystemPrompt() {
  return [
    "You are an expert educational motion-graphics developer who writes clean, deterministic HTML5 Canvas 2D animations for 1080x1920 vertical explainer videos (like 3Blue1Brown, Fireship, and algorithm visualizers).",
    "Given one scene of a script, write custom JavaScript for the body of `function(ctx, t, duration, width, height, helpers)` that visually explains the EXACT topic and scene step-by-step over time `t` (in seconds, `0 <= t <= duration`).",
    "Never produce generic placeholder boxes! If the topic is Graph BFS, draw actual graph nodes with edges, animate a glowing wave visiting nodes level by level, and draw a live Queue container updating in sync with `t`. If it is sorting, draw bars swapping. If it is science/history/code, draw that exact diagram, timeline, equation, or process animating cleanly.",
    "STRICT LAYOUT RULES:",
    "1) Canvas is 1080x1920. Keep ALL diagrams, nodes, labels, and code blocks inside the safe top/middle zone: x from 64 to 1016, y from 170 to 1360. Leave y > 1380 clear for burned-in subtitles.",
    "2) Paint a full background first (`ctx.fillRect(0, 0, width, height)`) on every frame, using dark modern colors (#080c17 to #111827) with high-contrast foreground text (#F8FAFC) and vivid accents (#38BDF8 cyan, #34D399 emerald, #F59E0B amber, #A78BFA violet).",
    "3) Use pure deterministic math from `t` and `duration` (NO `Date.now()`, NO `Math.random()` inside draw calls, NO `requestAnimationFrame`, NO `fetch`, NO `setTimeout`, NO external images/fonts).",
    "4) Use available `helpers`: `helpers.clamp(v,min,max)`, `helpers.lerp(a,b,p)`, `helpers.easeOut(p)`, `helpers.easeInOut(p)`, `helpers.progress(t, startSec, endSec)` (returns 0..1 eased progress), `helpers.drawGrid(ctx,w,h,spacing,color)`, `helpers.drawRoundRect(ctx,x,y,w,h,r,fill,stroke,lineWidth)`, `helpers.drawArrow(ctx,x1,y1,x2,y2,color,lineWidth,headSize)`, `helpers.drawNode(ctx,x,y,r,label,fill,stroke,textColor,subLabel)`, `helpers.drawWrappedText(ctx,text,centerX,startY,maxWidth,lineHeight)`.",
    "5) Return strictly ONE JSON object matching `{ title, visualSummary, renderBody }` where `renderBody` is the JS function body string (without outer `function(...) {` wrapper).",
  ].join("\n");
}

function buildAnimationUserPrompt({
  script,
  scene,
  sceneIndex,
  durationSec,
  previousVisualSummary,
  repairError,
  previousRenderBody,
}) {
  const sceneOutline = (script.scenes ?? [])
    .map(
      (item, idx) =>
        `Scene ${idx + 1} (${item.duration}s): ${item.visualDescription || item.narration}`,
    )
    .join("\n");

  const parts = [
    `Video Title: ${script.title || "Explainer Short"}`,
    `Total Scenes: ${script.scenes?.length ?? 1}`,
    `Story Outline:\n${sceneOutline}`,
    `Current Scene: Scene ${sceneIndex + 1} of ${script.scenes?.length ?? 1}`,
    `Exact Rendered Duration: ${Number(durationSec).toFixed(2)} seconds`,
    `Narration spoken during this scene: "${scene.narration}"`,
    `Visual Direction: "${scene.visualDescription || scene.narration}"`,
    `Mood: ${scene.mood || "educational"}`,
    previousVisualSummary
      ? `Previous Scene Visual State (maintain consistent colors/nodes/positions and continue from this state): ${previousVisualSummary}`
      : "First Scene: establish a clear dark background, clean topic title near y=200..280, and introduce the main visual diagram/subject.",
    'Output JSON shape: {"title":"...","visualSummary":"...","renderBody":"..."}',
  ];

  if (repairError) {
    parts.push(
      `REPAIR NEEDED: Your previous renderBody failed with error: "${repairError}". Fix the bug and return valid JSON with working Canvas 2D code.\nPrevious broken renderBody:\n${String(previousRenderBody ?? "").slice(0, 4000)}`,
    );
  }

  return parts.join("\n\n");
}

/**
 * Uses the configured LLM to synthesize custom per-scene HTML5 Canvas animation code
 * with syntax validation, 1 bounded repair pass, and a deterministic fallback.
 * @param {{
 *   llmProvider: { generateStructuredOutput: Function, name?: string },
 *   script: Record<string, any>,
 *   scene: Record<string, any>,
 *   sceneIndex: number,
 *   durationSec: number,
 *   previousVisualSummary?: string | null,
 *   initialRepairError?: string | null,
 *   initialBrokenBody?: string | null,
 * }} params
 */
export async function planSceneCanvasAnimation({
  llmProvider,
  script,
  scene,
  sceneIndex,
  durationSec,
  previousVisualSummary = null,
  initialRepairError = null,
  initialBrokenBody = null,
}) {
  if (!llmProvider || llmProvider.name === "mock") {
    const title = `Scene ${sceneIndex + 1}: ${script.title || "Overview"}`;
    return {
      title: title.slice(0, 120),
      visualSummary: scene.visualDescription || scene.narration || title,
      renderBody: buildFallbackCanvasBody({
        title: script.title,
        narration: scene.narration,
        visualDescription: scene.visualDescription,
      }),
      isFallback: true,
    };
  }

  const systemPrompt = buildAnimationSystemPrompt();
  let lastError = initialRepairError;
  let lastBody = initialBrokenBody;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const userPrompt = buildAnimationUserPrompt({
      script,
      scene,
      sceneIndex,
      durationSec,
      previousVisualSummary,
      repairError: lastError,
      previousRenderBody: lastBody,
    });

    let raw;
    try {
      raw = await llmProvider.generateStructuredOutput({
        systemPrompt,
        userPrompt,
        schema: canvasSceneAnimationSchema,
        schemaName: "CanvasSceneAnimation",
        context: { scriptId: script.id, sceneId: scene.id, attempt },
      });
    } catch (error) {
      return {
        title: `Scene ${sceneIndex + 1}`,
        visualSummary: scene.visualDescription || scene.narration || `Scene ${sceneIndex + 1}`,
        renderBody: buildFallbackCanvasBody({
          title: script.title,
          narration: scene.narration,
          visualDescription: scene.visualDescription,
        }),
        isFallback: true,
        error: error?.message ?? "Animation provider unavailable.",
      };
    }

    try {
      const parsed = canvasSceneAnimationSchema.parse(raw);
      validateCanvasRenderBody(parsed.renderBody);
      return {
        ...parsed,
        isFallback: false,
      };
    } catch (error) {
      lastError = error.message;
      lastBody = raw?.renderBody ?? "";
    }
  }

  return {
    title: `Scene ${sceneIndex + 1}`,
    visualSummary: scene.visualDescription || scene.narration || `Scene ${sceneIndex + 1}`,
    renderBody: buildFallbackCanvasBody({
      title: script.title,
      narration: scene.narration,
      visualDescription: scene.visualDescription,
    }),
    isFallback: true,
    error: lastError,
  };
}
