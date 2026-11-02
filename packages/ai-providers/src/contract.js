/**
 * Shared provider contract implemented by every LLM adapter.
 * @typedef {object} LLMProvider
 * @property {string} name Stable provider identifier used in persisted script metadata.
 * @property {string} [model] Configured model identifier.
 * @property {(input: {systemPrompt?: string, userPrompt: string}) => Promise<string>} generateText
 * @property {(input: {systemPrompt?: string, userPrompt: string, jsonSchema?: object, context?: object}) => Promise<object>} generateStructuredOutput
 * @property {() => Promise<{ok: boolean, provider: string}>} healthCheck
 */

export {};
