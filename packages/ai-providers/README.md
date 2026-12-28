# AI Providers

The package exports a common JavaScript LLM provider contract with `generateText`, `generateStructuredOutput`, and `healthCheck` methods.

- `OllamaProvider` uses the local Ollama HTTP API and configured model.
- `GeminiProvider` uses the server-side Gemini REST API and configured API key/model.
- `MockLLMProvider` returns deterministic, visibly test-only content.

Provider choice is explicit; failures do not trigger a fallback. Credentials are read by the worker only and must never be logged or sent to the browser. Adapters use Node's built-in `fetch`; no provider SDK dependency is required.

## Planned stock media

Pixabay, Pexels, and Openverse with Wikimedia Commons check the source metadata against the planned shot's required terms. Results must also match the shot query and fit its requested duration. Licensing details stay with the asset for review.

Pixabay search responses are cached for up to 24 hours in the running worker and scoped to the full search request. The cache is bounded and starts empty after a restart.

### Optional local CLIP ranking

In the worker's Node environment, make the optional CPU inference runtime available from the workspace root.

```sh
npm install --no-save --package-lock=false @huggingface/transformers@3.8.1
```

Download [Xenova/clip-vit-base-patch32](https://huggingface.co/Xenova/clip-vit-base-patch32) and put `config.json`, `preprocessor_config.json`, `tokenizer.json`, `tokenizer_config.json`, and `onnx/model_quantized.onnx` in a local directory. Set `STOCK_CLIP_MODEL_DIRECTORY` to that absolute directory path and restart the worker.

The model compares up to three accepted candidates using their thumbnails. The worker loads only local model files and keeps metadata ranking available if the model or previews cannot load. Use the review step to check exact locations and rights before publishing.
