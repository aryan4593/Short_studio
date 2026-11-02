import { LLMProviderError, parseJsonOutput, requestJson } from "./errors.js";

/** Shared OpenAI-compatible HTTP adapter used by GroqCloud and OpenRouter. */
export class OpenAICompatibleProvider {
  constructor({
    name,
    baseUrl,
    apiKey,
    model,
    timeoutMs = 120_000,
    fetchFn = fetch,
    retryOptions,
    headers = {},
  }) {
    if (!apiKey)
      throw new Error(
        `${name.toUpperCase()}_API_KEY must be configured when LLM_PROVIDER=${name}.`,
      );
    if (!model)
      throw new Error(`${name.toUpperCase()}_MODEL must be configured when LLM_PROVIDER=${name}.`);
    this.name = name;
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.apiKey = apiKey;
    this.model = model;
    this.timeoutMs = timeoutMs;
    this.fetchFn = fetchFn;
    this.retryOptions = retryOptions;
    this.headers = headers;
  }

  async #request(path, options = {}) {
    return requestJson(
      this.fetchFn,
      `${this.baseUrl}${path}`,
      {
        ...options,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          ...(options.method === "GET" ? {} : { "Content-Type": "application/json" }),
          ...this.headers,
          ...options.headers,
        },
      },
      this.timeoutMs,
      this.name === "groq" ? "GroqCloud" : "OpenRouter",
      this.retryOptions,
    );
  }

  async #generate({ systemPrompt, userPrompt, structured = false }) {
    const payload = await this.#request("/chat/completions", {
      method: "POST",
      body: JSON.stringify({
        model: this.model,
        messages: [
          ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
          { role: "user", content: userPrompt },
        ],
        ...(structured ? { response_format: { type: "json_object" } } : {}),
      }),
    });
    const text = payload?.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim()) {
      throw new LLMProviderError(`${this.name} response did not include generated text.`, {
        code: "LLM_RESPONSE_ERROR",
      });
    }
    return text;
  }

  generateText(input) {
    return this.#generate(input);
  }

  async generateStructuredOutput(input) {
    return parseJsonOutput(await this.#generate({ ...input, structured: true }));
  }

  async healthCheck() {
    const payload = await this.#request("/models", { method: "GET" });
    const models = Array.isArray(payload?.data)
      ? payload.data.map((item) => item.id).filter(Boolean)
      : [];
    return { ok: true, provider: this.name, model: this.model, models };
  }
}
