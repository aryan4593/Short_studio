import {
  GeminiProvider,
  FallbackLLMProvider,
  GroqProvider,
  MockLLMProvider,
  OllamaProvider,
  OpenRouterProvider,
} from "@shorts/ai-providers";
import { workerConfig } from "../config/env.js";

let nextGroqCredentialIndex = 0;

/** Selects the configured provider chain; fallback only occurs when explicitly configured. */
export function createConfiguredLLMProvider(config = workerConfig) {
  const common = {
    timeoutMs: config.llmTimeoutMs,
    retryOptions: {
      maxRetries: config.llmMaxRetries ?? 3,
      baseDelayMs: config.llmRetryBaseDelayMs ?? 1_000,
      minRequestIntervalMs: config.llmMinRequestIntervalMs ?? 2_000,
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
      thinkingLevel: config.geminiThinkingLevel,
    });
  }
  if (config.llmProvider === "groq") {
    const credentials = [
      { apiKey: config.groqApiKey, model: config.groqModel, routeLabel: "groq-key-1" },
      ...(config.groqApiKey2
        ? [
            {
              apiKey: config.groqApiKey2,
              model: config.groqModel2 ?? config.groqModel,
              routeLabel: "groq-key-2",
            },
          ]
        : []),
    ];
    const startIndex = nextGroqCredentialIndex % credentials.length;
    nextGroqCredentialIndex = (startIndex + 1) % credentials.length;
    const orderedCredentials = [
      ...credentials.slice(startIndex),
      ...credentials.slice(0, startIndex),
    ];
    const providers = orderedCredentials.map(({ apiKey, model, routeLabel }) => {
      const provider = new GroqProvider({ ...common, apiKey, model });
      provider.routeLabel = routeLabel;
      return provider;
    });
    if (config.llmFallbackProvider === "gemini") {
      providers.push(
        new GeminiProvider({
          ...common,
          apiKey: config.geminiApiKey,
          model: config.geminiModel,
          thinkingLevel: config.geminiThinkingLevel,
        }),
      );
    }
    return providers.length === 1 ? providers[0] : new FallbackLLMProvider(providers);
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
