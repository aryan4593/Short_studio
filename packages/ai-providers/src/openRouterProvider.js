import { OpenAICompatibleProvider } from "./openAICompatibleProvider.js";

export class OpenRouterProvider extends OpenAICompatibleProvider {
  constructor({ siteUrl, appName, ...options }) {
    super({
      name: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      headers: {
        ...(siteUrl ? { "HTTP-Referer": siteUrl } : {}),
        ...(appName ? { "X-Title": appName } : {}),
      },
      ...options,
    });
  }
}
