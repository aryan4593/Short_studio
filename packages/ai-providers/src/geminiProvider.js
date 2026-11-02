import { LLMProviderError, parseJsonOutput, requestJson } from "./errors.js";

function toGeminiSchema(schema) {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (!schema || typeof schema !== "object") return schema;
  const supported = new Set([
    "type",
    "title",
    "description",
    "enum",
    "items",
    "minItems",
    "maxItems",
    "minimum",
    "maximum",
    "properties",
    "required",
    "anyOf",
  ]);
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([key]) => supported.has(key))
      .map(([key, value]) => [
        key,
        key === "properties" && value && typeof value === "object" && !Array.isArray(value)
          ? Object.fromEntries(
              Object.entries(value).map(([propertyName, propertySchema]) => [
                propertyName,
                toGeminiSchema(propertySchema),
              ]),
            )
          : toGeminiSchema(value),
      ]),
  );
}

/** @implements {import('./contract.js').LLMProvider} */
export class GeminiProvider {
  constructor({ apiKey, model, timeoutMs = 120_000, fetchFn = fetch, retryOptions }) {
    if (!apiKey) throw new Error("GEMINI_API_KEY must be configured when LLM_PROVIDER=gemini.");
    if (!model) throw new Error("GEMINI_MODEL must be configured when LLM_PROVIDER=gemini.");
    this.apiKey = apiKey;
    this.model = model;
    this.timeoutMs = timeoutMs;
    this.fetchFn = fetchFn;
    this.retryOptions = retryOptions;
    this.name = "gemini";
  }

  async #generate({ systemPrompt, userPrompt, jsonSchema, structured = false }) {
    const url = new URL(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`,
    );
    url.searchParams.set("key", this.apiKey);
    const payload = await requestJson(
      this.fetchFn,
      url,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(systemPrompt ? { systemInstruction: { parts: [{ text: systemPrompt }] } } : {}),
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          ...(structured
            ? {
                generationConfig: {
                  responseMimeType: "application/json",
                  ...(jsonSchema ? { responseSchema: toGeminiSchema(jsonSchema) } : {}),
                },
              }
            : {}),
        }),
      },
      this.timeoutMs,
      "Gemini",
      this.retryOptions,
    );
    const text = payload?.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? "")
      .join("")
      .trim();
    if (!text)
      throw new LLMProviderError("Gemini response did not include generated text.", {
        code: "LLM_RESPONSE_ERROR",
      });
    return text;
  }

  generateText(input) {
    return this.#generate(input);
  }

  async generateStructuredOutput(input) {
    return parseJsonOutput(await this.#generate({ ...input, structured: true }));
  }

  async healthCheck() {
    const url = new URL("https://generativelanguage.googleapis.com/v1beta/models");
    url.searchParams.set("key", this.apiKey);
    const payload = await requestJson(
      this.fetchFn,
      url,
      { method: "GET" },
      this.timeoutMs,
      "Gemini",
      this.retryOptions,
    );
    return {
      ok: true,
      provider: this.name,
      model: this.model,
      modelsAvailable: Array.isArray(payload.models),
    };
  }
}
