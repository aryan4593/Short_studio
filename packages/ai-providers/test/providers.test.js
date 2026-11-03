import test from "node:test";
import assert from "node:assert/strict";
import { GeminiProvider } from "../src/geminiProvider.js";
import { GroqProvider } from "../src/groqProvider.js";
import { MockLLMProvider } from "../src/mockLLMProvider.js";
import { OllamaProvider } from "../src/ollamaProvider.js";
import { OpenRouterProvider } from "../src/openRouterProvider.js";
import { requestJson } from "../src/errors.js";
import { FallbackLLMProvider } from "../src/fallbackProvider.js";

const jsonResult = { title: "A test", valid: true };

test("fallback provider keeps correction calls on the provider that succeeded", async () => {
  const calls = [];
  const provider = new FallbackLLMProvider([
    {
      name: "groq",
      model: "model-a",
      generateStructuredOutput: async () => {
        calls.push("groq");
        return { valid: false };
      },
    },
    {
      name: "gemini",
      model: "model-b",
      generateStructuredOutput: async () => {
        calls.push("gemini");
        return { valid: true };
      },
    },
  ]);

  assert.deepEqual(await provider.generateStructuredOutput({}), { valid: false });
  assert.deepEqual(await provider.generateStructuredOutput({ correction: true }), { valid: false });
  assert.deepEqual(calls, ["groq", "groq"]);
});

test("Ollama provider sends a non-streaming structured chat and parses JSON", async () => {
  let sent;
  const provider = new OllamaProvider({
    baseUrl: "http://localhost:11434/",
    model: "configured-model",
    fetchFn: async (url, options) => {
      sent = { url: String(url), options, body: JSON.parse(options.body) };
      return Response.json({ message: { content: JSON.stringify(jsonResult) } });
    },
  });
  assert.deepEqual(
    await provider.generateStructuredOutput({
      userPrompt: "Return JSON",
      jsonSchema: { type: "object" },
    }),
    jsonResult,
  );
  assert.equal(sent.url, "http://localhost:11434/api/chat");
  assert.equal(sent.body.model, "configured-model");
  assert.equal(sent.body.stream, false);
  assert.deepEqual(sent.body.format, { type: "object" });
});

test("Ollama health check lists local models and reports HTTP errors", async () => {
  const healthy = new OllamaProvider({
    baseUrl: "http://ollama.local",
    model: "model-x",
    fetchFn: async () => Response.json({ models: [{ name: "model-x" }] }),
  });
  assert.deepEqual(await healthy.healthCheck(), {
    ok: true,
    provider: "ollama",
    model: "model-x",
    models: ["model-x"],
  });
  const unavailable = new OllamaProvider({
    baseUrl: "http://ollama.local",
    model: "model-x",
    fetchFn: async () => new Response("", { status: 503 }),
  });
  await assert.rejects(unavailable.healthCheck(), /HTTP 503/);
  assert.throws(() => new OllamaProvider({ baseUrl: "http://localhost:11434" }), /OLLAMA_MODEL/);
});

test("Gemini provider requests JSON, parses output, and does not leak keys in errors", async () => {
  let sentUrl;
  let sentSchema;
  const provider = new GeminiProvider({
    apiKey: "test-secret",
    model: "configured-gemini-model",
    fetchFn: async (url, options) => {
      sentUrl = new URL(url);
      const generationConfig = JSON.parse(options.body).generationConfig;
      sentSchema = generationConfig.responseSchema;
      assert.equal(generationConfig.responseMimeType, "application/json");
      assert.equal(generationConfig.responseSchema.type, "object");
      return Response.json({
        candidates: [{ content: { parts: [{ text: JSON.stringify(jsonResult) }] } }],
      });
    },
  });
  assert.deepEqual(
    await provider.generateStructuredOutput({
      systemPrompt: "JSON only",
      userPrompt: "Return JSON",
      jsonSchema: {
        type: "object",
        properties: {
          title: { type: "string", maxLength: 30, pattern: "^#[a-z]+$" },
          hook: { type: "string" },
        },
      },
    }),
    jsonResult,
  );
  assert.equal(sentUrl.searchParams.get("key"), "test-secret");
  assert.equal(sentSchema.properties.title.pattern, undefined);
  assert.equal(sentSchema.properties.title.maxLength, undefined);
  assert.deepEqual(Object.keys(sentSchema.properties), ["title", "hook"]);
  assert.equal(sentSchema.additionalProperties, undefined);

  const failing = new GeminiProvider({
    apiKey: "test-secret",
    model: "model",
    fetchFn: async () => new Response("", { status: 403 }),
  });
  await assert.rejects(
    failing.healthCheck(),
    (error) => error.status === 403 && !error.message.includes("test-secret"),
  );
  assert.throws(() => new GeminiProvider({ model: "model" }), /GEMINI_API_KEY/);
});

test("Gemini provider can request JSON mode without an oversized response schema", async () => {
  let generationConfig;
  const provider = new GeminiProvider({
    apiKey: "test-secret",
    model: "gemini-3.8-flash",
    fetchFn: async (_url, options) => {
      generationConfig = JSON.parse(options.body).generationConfig;
      return Response.json({
        candidates: [{ content: { parts: [{ text: JSON.stringify(jsonResult) }] } }],
      });
    },
  });
  assert.deepEqual(
    await provider.generateStructuredOutput({ userPrompt: "Return JSON." }),
    jsonResult,
  );
  assert.deepEqual(generationConfig, {
    responseMimeType: "application/json",
    thinkingConfig: { thinkingLevel: "low" },
  });
});

test("mock provider is deterministic and visibly marks test output", async () => {
  const mock = new MockLLMProvider();
  const input = {
    topic: "demo topic",
    config: { targetDuration: 30, language: "English", sceneCount: 5, includeCallToAction: true },
  };
  const first = await mock.generateStructuredOutput({ context: input });
  const second = await mock.generateStructuredOutput({ context: input });
  assert.deepEqual(first, second);
  assert.match(first.title, /^TEST OUTPUT:/);
  assert.match(first.description, /Test output only/);
});

test("GroqCloud uses the OpenAI-compatible API and supports structured JSON output", async () => {
  let request;
  const provider = new GroqProvider({
    apiKey: "groq-test-key",
    model: "groq-model",
    fetchFn: async (url, options) => {
      request = { url: String(url), options, body: JSON.parse(options.body) };
      return Response.json({ choices: [{ message: { content: JSON.stringify(jsonResult) } }] });
    },
  });
  assert.deepEqual(await provider.generateStructuredOutput({ userPrompt: "JSON" }), jsonResult);
  assert.equal(request.url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(request.options.headers.Authorization, "Bearer groq-test-key");
  assert.deepEqual(request.body.response_format, { type: "json_object" });
});

test("OpenRouter uses model listing health check and OpenRouter attribution headers", async () => {
  let request;
  const provider = new OpenRouterProvider({
    apiKey: "router-test-key",
    model: "vendor/model",
    siteUrl: "https://shorts.example",
    appName: "Shorts Studio",
    fetchFn: async (url, options) => {
      request = { url: String(url), options };
      return Response.json({ data: [{ id: "vendor/model" }] });
    },
  });
  assert.deepEqual(await provider.healthCheck(), {
    ok: true,
    provider: "openrouter",
    model: "vendor/model",
    models: ["vendor/model"],
  });
  assert.equal(request.url, "https://openrouter.ai/api/v1/models");
  assert.equal(request.options.headers["HTTP-Referer"], "https://shorts.example");
  assert.equal(request.options.headers["X-Title"], "Shorts Studio");
});

test("provider HTTP errors classify auth and rate limiting without retrying auth failures", async () => {
  let calls = 0;
  await assert.rejects(
    requestJson(
      async () => {
        calls += 1;
        return new Response("", { status: 401 });
      },
      "url",
      {},
      1000,
      "test",
      {
        sleepFn: async () => {},
      },
    ),
    (error) => error.code === "LLM_AUTH_ERROR" && error.status === 401,
  );
  assert.equal(calls, 1);
  await assert.rejects(
    requestJson(async () => new Response("", { status: 403 }), "url", {}, 1000, "test"),
    (error) => error.code === "LLM_FORBIDDEN",
  );
});

test("429 and 500 retry with bounded exponential delays then return useful errors", async () => {
  let calls = 0;
  const delays = [];
  const value = await requestJson(
    async () =>
      ++calls < 3
        ? new Response("", { status: calls === 1 ? 429 : 500 })
        : Response.json({ ok: true }),
    "url",
    {},
    1000,
    "test",
    { maxRetries: 2, baseDelayMs: 5, sleepFn: async (ms) => delays.push(ms) },
  );
  assert.deepEqual(value, { ok: true });
  assert.deepEqual(delays, [5, 10]);
  await assert.rejects(
    requestJson(async () => new Response("", { status: 500 }), "url", {}, 1000, "test", {
      maxRetries: 1,
      baseDelayMs: 1,
      sleepFn: async () => {},
    }),
    (error) => error.code === "LLM_SERVER_ERROR" && error.status === 500,
  );
});

test("transient server failures wait 1, 2, and 4 seconds before retrying", async () => {
  let calls = 0;
  const delays = [];
  const value = await requestJson(
    async () =>
      ++calls < 4
        ? new Response("temporary failure", { status: 500 })
        : Response.json({ ok: true }),
    "url",
    {},
    1000,
    "test",
    { maxRetries: 3, baseDelayMs: 1000, sleepFn: async (ms) => delays.push(ms) },
  );
  assert.deepEqual(value, { ok: true });
  assert.equal(calls, 4);
  assert.deepEqual(delays, [1_000, 2_000, 4_000]);
});

test("429 retry honors a provider cooldown embedded in its error message", async () => {
  let calls = 0;
  const delays = [];
  const result = await requestJson(
    async () =>
      ++calls === 1
        ? Response.json(
            { error: { message: "Rate limit reached. Please try again in 25.5s." } },
            { status: 429 },
          )
        : Response.json({ ok: true }),
    "url",
    {},
    1_000,
    "GroqCloud",
    { maxRetries: 1, baseDelayMs: 10, sleepFn: async (ms) => delays.push(ms) },
  );
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(delays, [25_500]);
});

test("provider errors retain safe upstream quota details for diagnosis", async () => {
  let calls = 0;
  await assert.rejects(
    requestJson(
      async () => {
        calls += 1;
        return Response.json(
          { error: { message: "Quota exceeded for generate_content_free_tier_requests." } },
          { status: 429 },
        );
      },
      "url",
      {},
      1000,
      "Gemini",
      { maxRetries: 3, baseDelayMs: 1, sleepFn: async () => {} },
    ),
    (error) =>
      error.code === "LLM_RATE_LIMITED" &&
      error.message.includes("generate_content_free_tier_requests"),
  );
  assert.equal(calls, 1);
});

test("timeout failures retry with backoff and stop after the configured bound", async () => {
  let calls = 0;
  const delays = [];
  await assert.rejects(
    requestJson(
      async () => {
        calls += 1;
        const timeout = new Error("aborted");
        timeout.name = "TimeoutError";
        throw timeout;
      },
      "url",
      {},
      1000,
      "test",
      { maxRetries: 2, baseDelayMs: 4, sleepFn: async (ms) => delays.push(ms) },
    ),
    (error) => error.code === "LLM_TIMEOUT",
  );
  assert.equal(calls, 3);
  assert.deepEqual(delays, [4, 8]);
});
