import { OpenAICompatibleProvider } from "./openAICompatibleProvider.js";

export class GroqProvider extends OpenAICompatibleProvider {
  constructor(options) {
    super({ name: "groq", baseUrl: "https://api.groq.com/openai/v1", ...options });
  }
}
