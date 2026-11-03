import { LLMProviderError } from "./errors.js";

function safeFailure(error) {
  const message = String(error?.message ?? "Provider request failed")
    .replace(/AIza[\w-]{20,}/gu, "[redacted]")
    .replace(/gsk_[\w-]{20,}/gu, "[redacted]")
    .replace(/Bearer\s+[^\s,"]+/giu, "Bearer [redacted]");
  return `${error?.code ?? "ERROR"}: ${message}`.slice(0, 600);
}

/**
 * Calls providers in order and moves to the next provider after a failed request.
 * The active provider name/model reflect the provider that returned the last success.
 * @implements {import('./contract.js').LLMProvider}
 */
export class FallbackLLMProvider {
  #nextProviderIndex = 0;

  constructor(providers) {
    if (!Array.isArray(providers) || providers.length < 2) {
      throw new Error("FallbackLLMProvider requires at least two providers.");
    }
    this.providers = providers;
    this.name = providers[0].name;
    this.model = providers[0].model;
    this.routeLabel = providers[0].routeLabel ?? providers[0].name;
    this.fallbackUsed = false;
    this.maxAttempts = providers.length;
  }

  get remainingAttempts() {
    return Math.max(0, this.providers.length - this.#nextProviderIndex);
  }

  async #run(method, input) {
    const failures = [];
    let lastError;
    for (
      let providerIndex = this.#nextProviderIndex;
      providerIndex < this.providers.length;
      providerIndex += 1
    ) {
      const provider = this.providers[providerIndex];
      try {
        const result = await provider[method](input);
        this.name = provider.name;
        this.model = provider.model;
        this.routeLabel = provider.routeLabel ?? provider.name;
        this.fallbackUsed = providerIndex > 0;
        // Keep retries/correction calls on the provider that just succeeded.
        // Advance only when a provider call throws and the loop tries the next one.
        this.#nextProviderIndex = providerIndex;
        return result;
      } catch (error) {
        lastError = error;
        failures.push(`${provider.routeLabel ?? provider.name}: ${safeFailure(error)}`);
      }
    }

    this.#nextProviderIndex = this.providers.length;

    throw new LLMProviderError(`All configured LLM providers failed. ${failures.join(" | ")}`, {
      code: "LLM_PROVIDER_CHAIN_FAILED",
      status: lastError?.status,
      cause: lastError,
    });
  }

  generateText(input) {
    return this.#run("generateText", input);
  }

  generateStructuredOutput(input) {
    return this.#run("generateStructuredOutput", input);
  }

  async healthCheck() {
    const failures = [];
    let lastError;
    for (const provider of this.providers) {
      try {
        const result = await provider.healthCheck();
        this.name = provider.name;
        this.model = provider.model;
        this.routeLabel = provider.routeLabel ?? provider.name;
        this.fallbackUsed = provider !== this.providers[0];
        return { ...result, fallbackUsed: provider !== this.providers[0] };
      } catch (error) {
        lastError = error;
        failures.push(`${provider.routeLabel ?? provider.name}: ${safeFailure(error)}`);
      }
    }
    throw new LLMProviderError(
      `All configured LLM providers failed health checks. ${failures.join(" | ")}`,
      { code: "LLM_PROVIDER_CHAIN_FAILED", status: lastError?.status, cause: lastError },
    );
  }
}
