import {
  GeminiProvider,
  GroqProvider,
  MockLLMProvider,
  OllamaProvider,
  OpenRouterProvider,
} from "@shorts/ai-providers";
import { workerConfig } from "../config/env.js";

/** Selects exactly the configured provider; provider failures never trigger a hidden fallback. */
export function createConfiguredLLMProvider(config = workerConfig) {
  const common = {
    timeoutMs: config.llmTimeoutMs,
    retryOptions: {
      maxRetries: config.llmMaxRetries ?? 2,
      baseDelayMs: config.llmRetryBaseDelayMs ?? 250,
    },
  };
  if (config.llmProvider === "ollama") {
    return new OllamaProvider({
      ...common,
      baseUrl: config.ollamaBaseUrl,
      model: config.ollamaModel,
    });
  }
  if (config.llmProvider === "gemini") {
    return new GeminiProvider({
      ...common,
      apiKey: config.geminiApiKey,
      model: config.geminiModel,
    });
  }
  if (config.llmProvider === "groq") {
    return new GroqProvider({ ...common, apiKey: config.groqApiKey, model: config.groqModel });
  }
  if (config.llmProvider === "openrouter") {
    return new OpenRouterProvider({
      ...common,
      apiKey: config.openrouterApiKey,
      model: config.openrouterModel,
    });
  }
  if (config.llmProvider === "mock") return new MockLLMProvider();
  throw new Error(`Unsupported LLM_PROVIDER: ${config.llmProvider}`);
}
