import test from "node:test";
import assert from "node:assert/strict";
import {
  buildFallbackCanvasBody,
  planSceneCanvasAnimation,
  validateCanvasRenderBody,
} from "../src/index.js";

test("validateCanvasRenderBody accepts valid Canvas 2D code and rejects unsafe or broken syntax", () => {
  const valid = validateCanvasRenderBody(
    'ctx.fillStyle = "#090d16"; ctx.fillRect(0, 0, width, height);',
  );
  assert.match(valid, /fillRect/u);

  assert.throws(
    () => validateCanvasRenderBody('fetch("https://evil.example"); ctx.fillRect(0,0,10,10);'),
    /Disallowed token fetch\(\)/u,
  );
  assert.throws(
    () => validateCanvasRenderBody("function broken( { ctx.fillRect(0,0,10,10);"),
    /Invalid animation syntax/u,
  );
});

test("planSceneCanvasAnimation repairs invalid syntax once and falls back cleanly on repeated failure", async () => {
  let calls = 0;
  const llmRepairing = {
    name: "groq",
    async generateStructuredOutput({ userPrompt }) {
      calls += 1;
      if (calls === 1) {
        return {
          title: "BFS Step 1",
          visualSummary: "Graph with root A and neighbors B, C",
          renderBody: "ctx.fillStyle = '#090d16'; const broken = (;",
        };
      }
      assert.match(userPrompt, /REPAIR NEEDED/u);
      return {
        title: "BFS Step 1",
        visualSummary: "Graph with root A and neighbors B, C",
        renderBody:
          'ctx.fillStyle = "#090d16"; ctx.fillRect(0, 0, width, height); helpers.drawNode(ctx, 540, 480, 50, "A");',
      };
    },
  };

  const planned = await planSceneCanvasAnimation({
    llmProvider: llmRepairing,
    script: { id: "s1", title: "Graph BFS", scenes: [{ duration: 5, narration: "Start at A." }] },
    scene: { id: "sc1", duration: 5, narration: "Start at A.", visualDescription: "Draw node A" },
    sceneIndex: 0,
    durationSec: 5,
  });
  assert.equal(calls, 2);
  assert.equal(planned.isFallback, false);
  assert.match(planned.renderBody, /drawNode/u);

  const llmAlwaysBroken = {
    name: "groq",
    async generateStructuredOutput() {
      return {
        title: "Broken",
        visualSummary: "Broken",
        renderBody: "eval('bad')",
      };
    },
  };
  const fallback = await planSceneCanvasAnimation({
    llmProvider: llmAlwaysBroken,
    script: { id: "s1", title: "Graph BFS", scenes: [{ duration: 5, narration: "Start at A." }] },
    scene: { id: "sc1", duration: 5, narration: "Start at A.", visualDescription: "Draw node A" },
    sceneIndex: 0,
    durationSec: 5,
  });
  assert.equal(fallback.isFallback, true);
  assert.ok(fallback.renderBody.length > 50);
  assert.match(buildFallbackCanvasBody({ title: "BFS" }), /helpers\.drawRoundRect/u);
});

test("planSceneCanvasAnimation uses a deterministic visual when the AI provider fails", async () => {
  const planned = await planSceneCanvasAnimation({
    llmProvider: {
      name: "groq",
      async generateStructuredOutput() {
        throw new Error("Provider unavailable");
      },
    },
    script: { id: "script", title: "Imaginary City", scenes: [] },
    scene: {
      id: "scene",
      narration: "Explore the city.",
      visualDescription: "A floating city made of glass",
    },
    sceneIndex: 0,
    durationSec: 5,
  });
  assert.equal(planned.isFallback, true);
  assert.equal(planned.error, "Provider unavailable");
  assert.match(planned.renderBody, /A floating city made of glass/u);
  assert.doesNotThrow(() => validateCanvasRenderBody(planned.renderBody));
});
