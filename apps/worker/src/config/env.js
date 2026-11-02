import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ path: fileURLToPath(new URL("../../../../.env", import.meta.url)) });

export const workerConfig = z
  .object({
    redisUrl: z.string().url().default("redis://localhost:6379"),
    logLevel: z.string().default("info"),
    concurrency: z.coerce.number().int().min(1).max(32).default(2),
    llmProvider: z.enum(["ollama", "gemini", "groq", "openrouter", "mock"]).default("gemini"),
    ollamaBaseUrl: z.string().url().default("http://localhost:11434"),
    ollamaModel: z.string().trim().min(1).optional(),
    geminiApiKey: z.string().trim().min(1).optional(),
    geminiModel: z.string().trim().min(1).default("gemini-2.5-flash"),
    groqApiKey: z.string().trim().min(1).optional(),
    groqModel: z.string().trim().min(1).optional(),
    openrouterApiKey: z.string().trim().min(1).optional(),
    openrouterModel: z.string().trim().min(1).optional(),
    llmMaxRetries: z.coerce.number().int().min(0).max(5).default(2),
    llmRetryBaseDelayMs: z.coerce.number().int().min(10).max(10_000).default(250),
    llmTimeoutMs: z.coerce.number().int().min(1_000).max(300_000).default(120_000),
    scriptWordsPerMinute: z.coerce.number().int().min(60).max(240).default(145),
  })
  .superRefine((config, ctx) => {
    const required = {
      ollama: ["ollamaModel", "OLLAMA_MODEL"],
      gemini: ["geminiApiKey", "GEMINI_API_KEY"],
      groq: ["groqApiKey", "GROQ_API_KEY"],
      openrouter: ["openrouterApiKey", "OPENROUTER_API_KEY"],
    }[config.llmProvider];
    if (required && !config[required[0]]) {
      ctx.addIssue({
        code: "custom",
        path: [required[0]],
        message: `${required[1]} is required when LLM_PROVIDER=${config.llmProvider}.`,
      });
    }
    if (config.llmProvider === "groq" && !config.groqModel) {
      ctx.addIssue({
        code: "custom",
        path: ["groqModel"],
        message: "GROQ_MODEL is required when LLM_PROVIDER=groq.",
      });
    }
    if (config.llmProvider === "openrouter" && !config.openrouterModel) {
      ctx.addIssue({
        code: "custom",
        path: ["openrouterModel"],
        message: "OPENROUTER_MODEL is required when LLM_PROVIDER=openrouter.",
      });
    }
  })
  .parse({
    redisUrl: process.env.REDIS_URL,
    logLevel: process.env.LOG_LEVEL,
    concurrency: process.env.WORKER_CONCURRENCY,
    llmProvider: process.env.LLM_PROVIDER,
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL,
    ollamaModel: process.env.OLLAMA_MODEL || undefined,
    geminiApiKey: process.env.GEMINI_API_KEY || undefined,
    geminiModel: process.env.GEMINI_MODEL || undefined,
    groqApiKey: process.env.GROQ_API_KEY || undefined,
    groqModel: process.env.GROQ_MODEL,
    openrouterApiKey: process.env.OPENROUTER_API_KEY || undefined,
    openrouterModel: process.env.OPENROUTER_MODEL,
    llmMaxRetries: process.env.LLM_MAX_RETRIES,
    llmRetryBaseDelayMs: process.env.LLM_RETRY_BASE_DELAY_MS,
    llmTimeoutMs: process.env.LLM_TIMEOUT_MS,
    scriptWordsPerMinute: process.env.SCRIPT_WORDS_PER_MINUTE,
  });
