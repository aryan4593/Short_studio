import assert from "node:assert/strict";
import test from "node:test";
import { chooseVideoIdea } from "../src/videoIdea.js";

const config = { targetDuration: 45, tone: "Storytelling", language: "English" };
const preferences = "A mystery set in a garden";
const ideas = ["Blue roses", "Missing seeds", "Talking trees"].map((topic) => ({
  topic,
  prompt: "Tell a mystery about " + topic,
}));

test("idea selection keeps topic and prompt paired and sends the creator's preferences", async () => {
  const provider = {
    async generateStructuredOutput({ userPrompt }) {
      assert.deepEqual(JSON.parse(userPrompt), {
        task: "video-ideas",
        preferences,
        seconds: 45,
        tone: "Storytelling",
        language: "English",
      });
      return { ideas };
    },
  };
  const picked = await chooseVideoIdea({ provider, preferences, config });
  assert.deepEqual(
    picked,
    ideas.find((idea) => idea.topic === picked.topic),
  );
});

test("idea selection rejects incomplete, duplicate and unusable AI responses", async () => {
  for (const invalid of [
    [],
    [ideas[0], ideas[1], ideas[0]],
    [...ideas.slice(0, 2), { topic: "No brief", prompt: "  " }],
  ]) {
    const provider = {
      async generateStructuredOutput() {
        return { ideas: invalid };
      },
    };
    await assert.rejects(chooseVideoIdea({ provider, preferences: "", config }));
  }
});
