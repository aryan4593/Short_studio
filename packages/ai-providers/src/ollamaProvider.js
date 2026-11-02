import { LLMProviderError, parseJsonOutput, requestJson } from "./errors.js";

/** @implements {import('./contract.js').LLMProvider} */
export class OllamaProvider {
  constructor({ baseUrl, model, timeoutMs = 120_000, fetchFn = fetch, retryOptions }) {
    if (!baseUrl) throw new Error("OLLAMA_BASE_URL must be configured.");
    if (!model) throw new Error("OLLAMA_MODEL must be configured when LLM_PROVIDER=ollama.");
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.model = model;
    this.timeoutMs = timeoutMs;
    this.fetchFn = fetchFn;
    this.retryOptions = retryOptions;
    this.name = "ollama";
  }

  async #chat({ systemPrompt, userPrompt, jsonSchema }) {
    const payload = await requestJson(
      this.fetchFn,
      `${this.baseUrl}/api/chat`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.model,
          stream: false,
          ...(jsonSchema ? { format: jsonSchema } : {}),
          messages: [
            ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
            { role: "user", content: userPrompt },
          ],
        }),
      },
      this.timeoutMs,
      "Ollama",
      this.retryOptions,
    );
    if (typeof payload?.message?.content !== "string") {
      throw new LLMProviderError("Ollama response did not include message content.", {
        code: "LLM_RESPONSE_ERROR",
      });
    }
    return payload.message.content;
  }

  generateText(input) {
    return this.#chat(input);
  }

  async generateStructuredOutput(input) {
    return parseJsonOutput(await this.#chat({ ...input, jsonSchema: input.jsonSchema ?? "json" }));
  }

  async healthCheck() {
    const payload = await requestJson(
      this.fetchFn,
      `${this.baseUrl}/api/tags`,
      { method: "GET" },
      this.timeoutMs,
      "Ollama",
      this.retryOptions,
    );
    return {
      ok: true,
      provider: this.name,
      model: this.model,
      models: payload.models?.map(({ name }) => name) ?? [],
    };
  }
}
