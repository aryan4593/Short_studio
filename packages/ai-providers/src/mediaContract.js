export class MediaProviderError extends Error {
  constructor(message, { code = "MEDIA_PROVIDER_ERROR", status, cause } = {}) {
    super(message, { cause });
    this.name = "MediaProviderError";
    this.code = code;
    this.status = status;
  }
}

export class TTSProviderError extends Error {
  constructor(message, { code = "TTS_PROVIDER_ERROR", status, cause } = {}) {
    super(message, { cause });
    this.name = "TTSProviderError";
    this.code = code;
    this.status = status;
  }
}

/**
 * Shared contract implemented by every image/stock media adapter.
 * @typedef {object} MediaProvider
 * @property {string} name Stable provider identifier persisted in GeneratedAsset.
 * @property {(input: {
 *   description: string,
 *   generationRequest?: string,
 *   aspectRatio?: string,
 *   style?: string,
 *   excludeIds?: string[],
 *   shotQuery?: string,
 *   requiredTerms?: string[],
 * }) => Promise<{
 *   provider: string,
 *   providerAssetId: string,
 *   mimeType: string,
 *   bytes: Buffer,
 *   width?: number,
 *   height?: number,
 *   license?: string,
 *   attribution?: string,
 *   isMock?: boolean,
 *   metadata?: Record<string, unknown>,
 * }>} resolveImage
 * @property {(input: {
 *   description: string,
 *   generationRequest?: string,
 *   aspectRatio?: string,
 *   style?: string,
 *   minDurationSec?: number,
 *   excludeIds?: string[],
 *   shotQuery?: string,
 *   requiredTerms?: string[],
 * }) => Promise<{
 *   provider: string,
 *   providerAssetId: string,
 *   mimeType: string,
 *   bytes: Buffer,
 *   width?: number,
 *   height?: number,
 *   durationSec?: number,
 *   license?: string,
 *   attribution?: string,
 *   isMock?: boolean,
 *   metadata?: Record<string, unknown>,
 * }>} [resolveVideo]
 * @property {() => Promise<{ ok: boolean, provider: string }>} healthCheck
 */

/**
 * Shared contract implemented by every text-to-speech adapter.
 * @typedef {object} TTSProvider
 * @property {string} name Stable provider identifier persisted in GeneratedAsset.
 * @property {(input: {
 *   text: string,
 *   voice?: string,
 *   language?: string,
 *   targetDurationSec?: number,
 *   wordsPerMinute?: number,
 * }) => Promise<{
 *   provider: string,
 *   voice: string,
 *   mimeType: string,
 *   audioBytes: Buffer,
 *   durationMs: number,
 *   sampleRate: number,
 *   isMock?: boolean,
 *   metadata?: Record<string, unknown>,
 * }>} synthesize
 * @property {() => Promise<{ ok: boolean, provider: string }>} healthCheck
 */

/**
 * Shared contract reserved for audio transcription adapters when aligning external audio.
 * @typedef {object} TranscriptionProvider
 * @property {string} name
 * @property {(input: {
 *   audioBytes: Buffer,
 *   mimeType: string,
 *   language?: string,
 * }) => Promise<{
 *   provider: string,
 *   cues: Array<{ startMs: number, endMs: number, text: string }>,
 * }>} transcribe
 */

export {};
