import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
dotenv.config({
  path: path.join(repoRoot, ".env"),
  // In local development the root .env is the configured source of truth.
  // This prevents stale shell exports (for example LLM_PROVIDER=gemini) from
  // silently selecting a different provider than the one the developer set.
  override: process.env.NODE_ENV !== "production",
});

export const workerConfig = z
  .object({
    redisUrl: z.string().url().default("redis://localhost:6379"),
    logLevel: z.string().default("info"),
    concurrency: z.coerce.number().int().min(1).max(32).default(1),
    llmProvider: z.enum(["ollama", "gemini", "groq", "openrouter", "mock"]).default("gemini"),
    llmFallbackProvider: z.enum(["none", "gemini"]).default("none"),
    ollamaBaseUrl: z.string().url().default("http://localhost:11434"),
    ollamaModel: z.string().trim().min(1).optional(),
    geminiApiKey: z.string().trim().min(1).optional(),
    geminiModel: z.string().trim().min(1).default("gemini-3.8-flash"),
    geminiThinkingLevel: z.enum(["low", "medium", "high"]).default("low"),
    groqApiKey: z.string().trim().min(1).optional(),
    groqApiKey2: z.string().trim().min(1).optional(),
    groqModel: z.string().trim().min(1).optional(),
    groqModel2: z.string().trim().min(1).optional(),
    openrouterApiKey: z.string().trim().min(1).optional(),
    openrouterModel: z.string().trim().min(1).optional(),
    llmMaxRetries: z.coerce.number().int().min(0).max(5).default(3),
    llmRetryBaseDelayMs: z.coerce.number().int().min(10).max(10_000).default(1_000),
    llmMinRequestIntervalMs: z.coerce.number().int().min(0).max(60_000).default(2_000),
    llmTimeoutMs: z.coerce.number().int().min(1_000).max(300_000).default(60_000),
    scriptWordsPerMinute: z.coerce.number().int().min(60).max(240).default(145),
    mediaProvider: z.enum(["mock", "pexels", "pixabay", "openverse"]).default("mock"),
    pexelsApiKey: z.string().trim().min(1).optional(),
    pixabayApiKey: z.string().trim().min(1).optional(),
    ttsProvider: z.enum(["mock", "piper"]).default("mock"),
    piperBinPath: z.string().trim().min(1).default("piper"),
    piperModelPath: z.string().trim().min(1).optional(),
    mediaStorageDir: z
      .string()
      .trim()
      .min(1)
      .default("./storage/media")
      .transform((dir) => (path.isAbsolute(dir) ? dir : path.resolve(repoRoot, dir))),
    ffmpegBinPath: z.string().trim().min(1).default("ffmpeg"),
    ffprobeBinPath: z.string().trim().min(1).default("ffprobe"),
    chromeBinPath: z.string().trim().min(1).optional(),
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
    if (config.groqModel2 && !config.groqApiKey2) {
      ctx.addIssue({
        code: "custom",
        path: ["groqModel2"],
        message: "GROQ_MODEL_2 requires GROQ_API_KEY_2.",
      });
    }
    if (config.llmFallbackProvider === "gemini") {
      if (config.llmProvider !== "groq") {
        ctx.addIssue({
          code: "custom",
          path: ["llmFallbackProvider"],
          message: "LLM_FALLBACK_PROVIDER=gemini is supported with LLM_PROVIDER=groq.",
        });
      }
      if (!config.groqApiKey2) {
        ctx.addIssue({
          code: "custom",
          path: ["groqApiKey2"],
          message: "GROQ_API_KEY_2 is required for the Groq-to-Gemini fallback chain.",
        });
      }
      if (!config.geminiApiKey) {
        ctx.addIssue({
          code: "custom",
          path: ["geminiApiKey"],
          message: "GEMINI_API_KEY is required when LLM_FALLBACK_PROVIDER=gemini.",
        });
      }
    }
    if (config.llmProvider === "openrouter" && !config.openrouterModel) {
      ctx.addIssue({
        code: "custom",
        path: ["openrouterModel"],
        message: "OPENROUTER_MODEL is required when LLM_PROVIDER=openrouter.",
      });
    }
    if (config.mediaProvider === "pexels" && !config.pexelsApiKey) {
      ctx.addIssue({
        code: "custom",
        path: ["pexelsApiKey"],
        message: "PEXELS_API_KEY is required when MEDIA_PROVIDER=pexels.",
      });
    }
    if (config.mediaProvider === "pixabay" && !config.pixabayApiKey) {
      ctx.addIssue({
        code: "custom",
        path: ["pixabayApiKey"],
        message: "PIXABAY_API_KEY is required when MEDIA_PROVIDER=pixabay.",
      });
    }
    if (config.ttsProvider === "piper" && !config.piperModelPath) {
      ctx.addIssue({
        code: "custom",
        path: ["piperModelPath"],
        message: "PIPER_MODEL_PATH is required when TTS_PROVIDER=piper.",
      });
    }
  })
  .parse({
    redisUrl: process.env.REDIS_URL,
    logLevel: process.env.LOG_LEVEL,
    concurrency: process.env.WORKER_CONCURRENCY,
    llmProvider: process.env.LLM_PROVIDER,
    llmFallbackProvider: process.env.LLM_FALLBACK_PROVIDER,
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL,
    ollamaModel: process.env.OLLAMA_MODEL || undefined,
    geminiApiKey: process.env.GEMINI_API_KEY || undefined,
    geminiModel: process.env.GEMINI_MODEL || undefined,
    geminiThinkingLevel: process.env.GEMINI_THINKING_LEVEL,
    groqApiKey: process.env.GROQ_API_KEY || undefined,
    groqApiKey2: process.env.GROQ_API_KEY_2 || undefined,
    groqModel: process.env.GROQ_MODEL || undefined,
    groqModel2: process.env.GROQ_MODEL_2 || undefined,
    openrouterApiKey: process.env.OPENROUTER_API_KEY || undefined,
    openrouterModel: process.env.OPENROUTER_MODEL || undefined,
    llmMaxRetries: process.env.LLM_MAX_RETRIES,
    llmRetryBaseDelayMs: process.env.LLM_RETRY_BASE_DELAY_MS,
    llmMinRequestIntervalMs: process.env.LLM_MIN_REQUEST_INTERVAL_MS,
    llmTimeoutMs: process.env.LLM_TIMEOUT_MS,
    scriptWordsPerMinute: process.env.SCRIPT_WORDS_PER_MINUTE,
    mediaProvider: process.env.MEDIA_PROVIDER,
    pexelsApiKey: process.env.PEXELS_API_KEY || undefined,
    pixabayApiKey: process.env.PIXABAY_API_KEY || undefined,
    ttsProvider: process.env.TTS_PROVIDER,
    piperBinPath: process.env.PIPER_BIN_PATH || undefined,
    piperModelPath: process.env.PIPER_MODEL_PATH || undefined,
    mediaStorageDir: process.env.MEDIA_STORAGE_DIR || undefined,
    ffmpegBinPath: process.env.FFMPEG_BIN_PATH || undefined,
    ffprobeBinPath: process.env.FFPROBE_BIN_PATH || undefined,
    chromeBinPath: process.env.CHROME_BIN_PATH || undefined,
  });
