import assert from "node:assert/strict";
import test from "node:test";
import { shortRequestSchema } from "../src/services/shortService.js";

test("random generation accepts empty or brief preferences without weakening other requests", () => {
  assert.equal(shortRequestSchema.parse({ random: true }).preferences, "");
  assert.equal(
    shortRequestSchema.parse({ random: true, preferences: "  Jazz " }).preferences,
    "Jazz",
  );
  for (const body of [
    {},
    { prompt: "Jazz" },
    { preferences: "Jazz" },
    { random: "true" },
    { random: true, prompt: "Full description" },
    { random: true, scriptId: "123" },
    { random: true, preferences: "x".repeat(2001) },
    { random: true, preferences: {} },
  ])
    assert.equal(shortRequestSchema.safeParse(body).success, false);
});
