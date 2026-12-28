import assert from "node:assert/strict";
import test from "node:test";
import { planShortShots } from "../src/visual/shotPlanner.js";

const script = {
  id: "script-japan",
  title: "Spring in Japan",
  scenes: [
    {
      id: "scene-kyoto",
      duration: 7,
      narration: "The blossoms are falling in Kyoto.",
      visualDescription: "Show a canal in Kyoto under cherry blossoms.",
    },
    {
      id: "scene-train",
      duration: 6,
      narration: "The rail line continues to another town.",
      visualDescription: "Animate a map of the route.",
    },
  ],
};

const stock = {
  sceneId: "scene-kyoto",
  mode: "stock",
  shots: [
    {
      description: "Wide view of a canal under cherry blossoms",
      query: "Kyoto canal sakura",
      requiredTerms: ["Kyoto"],
    },
    {
      description: "Petals floating on water",
      query: "Kyoto sakura petals water",
      requiredTerms: ["Kyoto"],
    },
  ],
};
const animation = {
  sceneId: "scene-train",
  mode: "animation",
  shots: [
    { description: "An animated railway route", query: "railway route map", requiredTerms: [] },
  ],
};

test("one planning request accepts two stock shots and restores script scene order", async () => {
  let calls = 0;
  const result = await planShortShots({
    script,
    provider: {
      async generateStructuredOutput({ userPrompt, context }) {
        calls += 1;
        assert.equal(context.task, "short-shot-planning");
        assert.deepEqual(
          JSON.parse(userPrompt).scenes.map(({ sceneId, duration }) => [sceneId, duration]),
          [
            ["scene-kyoto", 7],
            ["scene-train", 6],
          ],
        );
        return { scenes: [animation, stock] };
      },
    },
  });
  assert.equal(calls, 1);
  assert.deepEqual(result.scenes, [stock, animation]);
});

test("missing, duplicate or invalid scenes and provider failures leave usable fallback shots", async () => {
  const fallback = await planShortShots({ script });
  assert.deepEqual(
    fallback.scenes.map(({ sceneId, mode, shots }) => [sceneId, mode, shots.length]),
    [
      ["scene-kyoto", "stock", 1],
      ["scene-train", "animation", 1],
    ],
  );
  assert.deepEqual(fallback.scenes[0].shots[0].requiredTerms, ["Kyoto"]);
  assert.match(fallback.scenes[0].shots[0].query, /^Kyoto /u);
  assert.ok(fallback.scenes[0].shots[0].query.split(" ").length <= 5);

  for (const scenes of [
    [stock],
    [stock, stock],
    [stock, { ...animation, sceneId: "other" }],
    [stock, { ...animation, shots: stock.shots }],
    [{ ...stock, shots: [...stock.shots, stock.shots[0]] }, animation],
  ]) {
    const provider = { generateStructuredOutput: async () => ({ scenes }) };
    assert.deepEqual(await planShortShots({ script, provider }), fallback);
  }
  const unavailable = {
    generateStructuredOutput: async () => {
      throw new Error("offline");
    },
  };
  assert.deepEqual(await planShortShots({ script, provider: unavailable }), fallback);
});
