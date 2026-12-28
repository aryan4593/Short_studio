import { createHash } from "node:crypto";
import { MediaProviderError } from "./mediaContract.js";
import { buildPexelsSearchQueries } from "./pexelsMediaProvider.js";
import { plannedStockQueries, rankPlannedStockCandidates } from "./stockMatch.js";

const searchCaches = new WeakMap();
const CACHE_TTL_MS = 24 * 60 * 60 * 1_000;
const CACHE_LIMIT = 512;

const extensionMimeMap = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp4: "video/mp4",
};

function mimeFromUrl(url, headerType, fallbackMime = "image/jpeg") {
  if (
    typeof headerType === "string" &&
    (headerType.startsWith("image/") || headerType.startsWith("video/"))
  ) {
    return headerType.split(";")[0].trim().toLowerCase();
  }
  const match = /\.([a-zA-Z0-9]+)(?:$|\?)/u.exec(url);
  return extensionMimeMap[match?.[1]?.toLowerCase()] ?? fallbackMime;
}

function selectBestPixabayVideo(hit, aspectRatio = "9:16") {
  const candidates = ["large", "medium", "small", "tiny"]
    .map((tier) => hit?.videos?.[tier])
    .filter((file) => file?.url);
  if (!candidates.length) return null;

  const preferPortrait = aspectRatio === "9:16";
  const scored = candidates
    .map((file) => {
      const w = Number(file.width ?? 0);
      const h = Number(file.height ?? 0);
      const isPortrait = h >= w;
      const orientationScore = preferPortrait === isPortrait ? 1_000 : 0;
      const hdScore = w >= 720 && w <= 1920 ? 300 : h >= 720 && h <= 1920 ? 250 : 100;
      return { file, score: orientationScore + hdScore + Math.min(Math.max(w, h), 1920) / 100 };
    })
    .sort((a, b) => b.score - a.score);

  return scored[0]?.file ?? candidates[0];
}

/** Free licensed stock video & photo adapter backed by the Pixabay API. */
export class PixabayMediaProvider {
  constructor({ apiKey, timeoutMs = 30_000, fetchFn = fetch } = {}) {
    if (!apiKey) {
      throw new Error("PIXABAY_API_KEY is required for PixabayMediaProvider.");
    }
    this.name = "pixabay";
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs;
    this.fetchFn = fetchFn;
  }

  async #fetchJson(url) {
    const identity = createHash("sha256").update(url).digest("hex");
    let cache = searchCaches.get(this.fetchFn);
    if (!cache) {
      cache = new Map();
      searchCaches.set(this.fetchFn, cache);
    }
    const entry = cache.get(identity);
    if (entry && entry.expiresAt > Date.now()) return entry.result;
    cache.delete(identity);
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
    const result = this.#requestJson(url).catch((error) => {
      if (cache.get(identity)?.result === result) cache.delete(identity);
      throw error;
    });
    cache.set(identity, { result, expiresAt: Date.now() + CACHE_TTL_MS });
    return result;
  }

  async #requestJson(url) {
    let response;
    try {
      response = await this.fetchFn(url, {
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      throw new MediaProviderError("Pixabay media search request failed.", {
        code: cause?.name === "TimeoutError" ? "MEDIA_TIMEOUT" : "MEDIA_UNAVAILABLE",
        cause,
      });
    }

    if (!response.ok) {
      throw new MediaProviderError(`Pixabay returned HTTP ${response.status}.`, {
        code:
          response.status === 400 || response.status === 401 || response.status === 403
            ? "MEDIA_AUTH_ERROR"
            : response.status === 429
              ? "MEDIA_RATE_LIMITED"
              : "MEDIA_HTTP_ERROR",
        status: response.status,
      });
    }

    return response.json();
  }

  async #downloadBytes(assetUrl, fallbackMime) {
    let downloadResponse;
    try {
      downloadResponse = await this.fetchFn(assetUrl, {
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      throw new MediaProviderError("Failed to download selected Pixabay media.", {
        code: cause?.name === "TimeoutError" ? "MEDIA_TIMEOUT" : "MEDIA_UNAVAILABLE",
        cause,
      });
    }

    if (!downloadResponse.ok) {
      throw new MediaProviderError(
        `Pixabay asset download returned HTTP ${downloadResponse.status}.`,
        {
          code: "MEDIA_DOWNLOAD_ERROR",
          status: downloadResponse.status,
        },
      );
    }

    const bytes = Buffer.from(await downloadResponse.arrayBuffer());
    const mimeType = mimeFromUrl(
      assetUrl,
      downloadResponse.headers?.get?.("content-type"),
      fallbackMime,
    );
    return { bytes, mimeType };
  }

  async resolveVideo({
    description,
    generationRequest,
    aspectRatio = "9:16",
    minDurationSec = 3,
    excludeIds = [],
    fallbackQuery,
    shotQuery,
    requiredTerms = [],
  }) {
    const queries = shotQuery
      ? plannedStockQueries(shotQuery, requiredTerms)
      : buildPexelsSearchQueries(description, generationRequest, fallbackQuery);
    const excluded = new Set((excludeIds ?? []).map(String));
    const preferPortrait = aspectRatio === "9:16";

    let chosenHit = null;
    let matchedQuery = queries[0];

    for (const query of queries) {
      const searchUrl = new URL("https://pixabay.com/api/videos/");
      searchUrl.searchParams.set("key", this.apiKey);
      searchUrl.searchParams.set("q", query);
      searchUrl.searchParams.set("per_page", "8");
      searchUrl.searchParams.set("safesearch", "true");

      const payload = await this.#fetchJson(searchUrl.toString());
      const hits = Array.isArray(payload?.hits) ? payload.hits : [];
      if (!hits.length) continue;

      const fresh = hits.filter(
        (hit) => !excluded.has(`video:${hit.id}`) && !excluded.has(String(hit.id)),
      );
      const pool = fresh.length ? fresh : hits;
      const portraitPool = preferPortrait
        ? pool.filter((hit) => {
            const sample = selectBestPixabayVideo(hit, aspectRatio);
            return sample && Number(sample.height ?? 0) >= Number(sample.width ?? 0);
          })
        : pool;
      const finalPool = portraitPool.length ? portraitPool : pool;
      const candidate = shotQuery
        ? (
            await rankPlannedStockCandidates(hits, {
              query: shotQuery,
              requiredTerms,
              excluded,
              aspectRatio,
              minDurationSec,
              fetchFn: this.fetchFn,
              describe: (hit) => {
                const file = selectBestPixabayVideo(hit, aspectRatio);
                return (
                  file && {
                    id: `video:${hit.id}`,
                    text: hit.tags,
                    width: file.width,
                    height: file.height,
                    duration: hit.duration,
                    thumbnail: hit.videos?.tiny?.thumbnail || file.thumbnail,
                  }
                );
              },
            })
          )[0]
        : (finalPool.find((hit) => Number(hit.duration ?? 0) >= minDurationSec) ?? finalPool[0]);
      if (candidate) {
        chosenHit = candidate;
        matchedQuery = query;
        break;
      }
    }

    if (!chosenHit) {
      throw new MediaProviderError(`No Pixabay stock video found for "${queries[0]}".`, {
        code: "MEDIA_NOT_FOUND",
      });
    }

    const file = selectBestPixabayVideo(chosenHit, aspectRatio);
    if (!file?.url) {
      throw new MediaProviderError("Pixabay video record is missing a downloadable MP4 file.", {
        code: "MEDIA_INVALID_RESPONSE",
      });
    }

    const { bytes, mimeType } = await this.#downloadBytes(file.url, "video/mp4");

    return {
      provider: this.name,
      providerAssetId: `video:${chosenHit.id}`,
      mimeType,
      bytes,
      width: file.width ?? undefined,
      height: file.height ?? undefined,
      durationSec: chosenHit.duration ?? undefined,
      license: "Pixabay License",
      attribution: chosenHit.user ? `Video by ${chosenHit.user} on Pixabay` : "Pixabay",
      isMock: false,
      metadata: {
        isMock: false,
        query: matchedQuery,
        pixabayUrl: chosenHit.pageURL,
        creator: chosenHit.user,
        durationSec: chosenHit.duration,
        tags: chosenHit.tags,
      },
    };
  }

  async resolveImage({
    description,
    generationRequest,
    aspectRatio = "9:16",
    excludeIds = [],
    fallbackQuery,
    shotQuery,
    requiredTerms = [],
  }) {
    const queries = shotQuery
      ? plannedStockQueries(shotQuery, requiredTerms)
      : buildPexelsSearchQueries(description, generationRequest, fallbackQuery);
    const orientation = aspectRatio === "9:16" ? "vertical" : "horizontal";
    const excluded = new Set((excludeIds ?? []).map(String));

    let chosenHit = null;
    let matchedQuery = queries[0];

    for (const query of queries) {
      const searchUrl = new URL("https://pixabay.com/api/");
      searchUrl.searchParams.set("key", this.apiKey);
      searchUrl.searchParams.set("q", query);
      searchUrl.searchParams.set("image_type", "photo");
      if (!shotQuery) searchUrl.searchParams.set("orientation", orientation);
      searchUrl.searchParams.set("per_page", "8");
      searchUrl.searchParams.set("safesearch", "true");

      const payload = await this.#fetchJson(searchUrl.toString());
      const hits = Array.isArray(payload?.hits) ? payload.hits : [];
      const candidate = shotQuery
        ? (
            await rankPlannedStockCandidates(hits, {
              query: shotQuery,
              requiredTerms,
              excluded,
              aspectRatio,
              fetchFn: this.fetchFn,
              describe: (hit) =>
                (hit.largeImageURL || hit.webformatURL) && {
                  id: String(hit.id),
                  text: hit.tags,
                  width: hit.imageWidth,
                  height: hit.imageHeight,
                  thumbnail: hit.previewURL,
                },
            })
          )[0]
        : (hits.find((hit) => !excluded.has(String(hit.id))) ?? hits[0]);
      if (candidate) {
        chosenHit = candidate;
        matchedQuery = query;
        break;
      }
    }

    if (!chosenHit) {
      throw new MediaProviderError(`No Pixabay stock photo found for "${queries[0]}".`, {
        code: "MEDIA_NOT_FOUND",
      });
    }

    const imageUrl = chosenHit.largeImageURL || chosenHit.webformatURL;
    if (!imageUrl) {
      throw new MediaProviderError("Pixabay photo record is missing an image URL.", {
        code: "MEDIA_INVALID_RESPONSE",
      });
    }

    const { bytes, mimeType } = await this.#downloadBytes(imageUrl, "image/jpeg");

    return {
      provider: this.name,
      providerAssetId: String(chosenHit.id),
      mimeType,
      bytes,
      width: chosenHit.imageWidth ?? undefined,
      height: chosenHit.imageHeight ?? undefined,
      license: "Pixabay License",
      attribution: chosenHit.user ? `Photo by ${chosenHit.user} on Pixabay` : "Pixabay",
      isMock: false,
      metadata: {
        isMock: false,
        query: matchedQuery,
        pixabayUrl: chosenHit.pageURL,
        photographer: chosenHit.user,
        tags: chosenHit.tags,
      },
    };
  }

  async healthCheck() {
    const searchUrl = new URL("https://pixabay.com/api/");
    searchUrl.searchParams.set("key", this.apiKey);
    searchUrl.searchParams.set("q", "nature");
    searchUrl.searchParams.set("per_page", "3");
    const response = await this.fetchFn(searchUrl.toString(), {
      signal: AbortSignal.timeout(Math.min(this.timeoutMs, 10_000)),
    });
    if (!response.ok) {
      throw new MediaProviderError(`Pixabay health check returned HTTP ${response.status}.`, {
        code: "MEDIA_UNAVAILABLE",
        status: response.status,
      });
    }
    return { ok: true, provider: this.name };
  }
}
