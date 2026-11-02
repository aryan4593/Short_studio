# AI Providers

The package exports a common JavaScript LLM provider contract with `generateText`, `generateStructuredOutput`, and `healthCheck` methods.

- `OllamaProvider` uses the local Ollama HTTP API and configured model.
- `GeminiProvider` uses the server-side Gemini REST API and configured API key/model.
- `MockLLMProvider` returns deterministic, visibly test-only content.

Provider choice is explicit; failures do not trigger a fallback. Credentials are read by the worker only and must never be logged or sent to the browser. Adapters use Node's built-in `fetch`; no provider SDK dependency is required.
