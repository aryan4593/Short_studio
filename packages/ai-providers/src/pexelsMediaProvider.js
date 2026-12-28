import { MediaProviderError } from "./mediaContract.js";
import { plannedStockQueries, rankPlannedStockCandidates } from "./stockMatch.js";

const extensionMimeMap = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp4: "video/mp4",
};

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "of",
  "in",
  "on",
  "at",
  "to",
  "for",
  "with",
  "by",
  "from",
  "into",
  "over",
  "across",
  "through",
  "during",
  "while",
  "as",
  "is",
  "are",
  "was",
  "were",
  "shot",
  "camera",
  "tracking",
  "pan",
  "panning",
  "zoom",
  "zooming",
  "close",
  "closeup",
  "wide",
  "angle",
  "slow",
  "slowly",
  "fast",
  "motion",
  "cinematic",
  "scene",
  "visual",
  "visuals",
  "footage",
  "clip",
  "video",
  "showing",
  "shows",
  "depicting",
  "featuring",
  "captures",
  "capturing",
  "view",
  "views",
  "sweeping",
  "gliding",
  "moving",
  "drone",
  "aerial",
  "style",
  "look",
]);

function extractKeywords(text, limit = 5) {
  const words = String(text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/gu, " ")
    .split(/\s+/u)
    .map((word) => word.trim())
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));
  const unique = [];
  for (const word of words) {
    if (!unique.includes(word)) unique.push(word);
    if (unique.length >= limit) break;
  }
  return unique;
}

/**
 * Produces progressively broader stock-search queries from a verbose scene description
 * so Pexels returns relevant visuals without failing on camera-direction jargon.
 * @param {string} [description]
 * @param {string} [generationRequest]
 * @param {string} [fallbackQuery]
 */
export function buildPexelsSearchQueries(description, generationRequest, fallbackQuery) {
  const raw = String(description || generationRequest || "").trim();
  const candidates = [];
  const pushQuery = (q) => {
    const clean = String(q ?? "")
      .trim()
      .slice(0, 120);
    if (clean && !candidates.includes(clean)) candidates.push(clean);
  };

  const primaryKeywords = extractKeywords(raw, 5);
  if (primaryKeywords.length >= 2) {
    pushQuery(primaryKeywords.join(" "));
  }
  if (raw) {
    pushQuery(raw.slice(0, 80));
  }
  if (primaryKeywords.length >= 3) {
    pushQuery(primaryKeywords.slice(0, 2).join(" "));
  } else if (primaryKeywords.length === 1) {
    pushQuery(primaryKeywords[0]);
  }
  const fallbackKeywords = extractKeywords(fallbackQuery, 3);
  if (fallbackKeywords.length) {
    pushQuery(fallbackKeywords.join(" "));
  }
  if (!candidates.length) {
    pushQuery("cinematic nature background");
  }
  return candidates;
}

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

function selectBestVideoFile(videoFiles = [], aspectRatio = "9:16") {
  const mp4Files = videoFiles.filter(
    (file) => file?.link && (!file.file_type || file.file_type === "video/mp4"),
  );
  if (!mp4Files.length) return null;

  const preferPortrait = aspectRatio === "9:16";
  const scored = mp4Files
    .map((file) => {
      const w = Number(file.width ?? 0);
      const h = Number(file.height ?? 0);
      const isPortrait = h >= w;
      const orientationScore = preferPortrait === isPortrait ? 1_000 : 0;
      const hdScore = w >= 720 && w <= 1920 ? 300 : w > 1920 ? 150 : 50;
      return { file, score: orientationScore + hdScore + Math.min(w, 1920) / 100 };
    })
    .sort((a, b) => b.score - a.score);

  return scored[0]?.file ?? mp4Files[0];
}

/** Licensed stock photo and video adapter backed by the Pexels Search API. */
export class PexelsMediaProvider {
  constructor({ apiKey, timeoutMs = 30_000, fetchFn = fetch } = {}) {
    if (!apiKey) {
      throw new Error("PEXELS_API_KEY is required for PexelsMediaProvider.");
    }
    this.name = "pexels";
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs;
    this.fetchFn = fetchFn;
  }

  async #fetchJson(url) {
    let response;
    try {
      response = await this.fetchFn(url, {
        headers: { Authorization: this.apiKey },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      throw new MediaProviderError("Pexels media search request failed.", {
        code: cause?.name === "TimeoutError" ? "MEDIA_TIMEOUT" : "MEDIA_UNAVAILABLE",
        cause,
      });
    }

    if (!response.ok) {
      throw new MediaProviderError(`Pexels returned HTTP ${response.status}.`, {
        code:
          response.status === 401 || response.status === 403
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
      throw new MediaProviderError("Failed to download selected Pexels media.", {
        code: cause?.name === "TimeoutError" ? "MEDIA_TIMEOUT" : "MEDIA_UNAVAILABLE",
        cause,
      });
    }

    if (!downloadResponse.ok) {
      throw new MediaProviderError(
        `Pexels asset download returned HTTP ${downloadResponse.status}.`,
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
    const orientation = aspectRatio === "9:16" ? "portrait" : "landscape";
    const excluded = new Set((excludeIds ?? []).map(String));

    let chosenPhoto = null;
    let matchedQuery = queries[0];

    for (const query of queries) {
      const searchUrl = new URL("https://api.pexels.com/v1/search");
      searchUrl.searchParams.set("query", query);
      if (!shotQuery) searchUrl.searchParams.set("orientation", orientation);
      searchUrl.searchParams.set("per_page", "8");

      const payload = await this.#fetchJson(searchUrl.toString());
      const photos = Array.isArray(payload?.photos) ? payload.photos : [];
      const candidate = shotQuery
        ? (
            await rankPlannedStockCandidates(photos, {
              query: shotQuery,
              requiredTerms,
              excluded,
              aspectRatio,
              fetchFn: this.fetchFn,
              describe: (photo) => ({
                id: String(photo.id),
                text: [photo.alt, photo.url].filter(Boolean).join(" "),
                width: photo.width,
                height: photo.height,
                thumbnail: photo.src?.tiny || photo.src?.small,
              }),
            })
          )[0]
        : (photos.find((photo) => !excluded.has(String(photo.id))) ?? photos[0]);
      if (candidate) {
        chosenPhoto = candidate;
        matchedQuery = query;
        break;
      }
    }

    if (!chosenPhoto) {
      throw new MediaProviderError(`No Pexels stock photo found for "${queries[0]}".`, {
        code: "MEDIA_NOT_FOUND",
      });
    }

    const imageUrl =
      (!shotQuery && chosenPhoto.src?.portrait) ||
      chosenPhoto.src?.large2x ||
      chosenPhoto.src?.large ||
      chosenPhoto.src?.original;
    if (!imageUrl) {
      throw new MediaProviderError("Pexels photo record is missing an image URL.", {
        code: "MEDIA_INVALID_RESPONSE",
      });
    }

    const { bytes, mimeType } = await this.#downloadBytes(imageUrl, "image/jpeg");

    return {
      provider: this.name,
      providerAssetId: String(chosenPhoto.id),
      mimeType,
      bytes,
      width: chosenPhoto.width ?? undefined,
      height: chosenPhoto.height ?? undefined,
      license: "Pexels License",
      attribution: chosenPhoto.photographer
        ? `Photo by ${chosenPhoto.photographer} on Pexels`
        : "Pexels",
      isMock: false,
      metadata: {
        isMock: false,
        query: matchedQuery,
        pexelsUrl: chosenPhoto.url,
        photographer: chosenPhoto.photographer,
        photographerUrl: chosenPhoto.photographer_url,
        alt: chosenPhoto.alt,
      },
    };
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
    const orientation = aspectRatio === "9:16" ? "portrait" : "landscape";
    const excluded = new Set((excludeIds ?? []).map(String));

    let chosenVideo = null;
    let matchedQuery = queries[0];

    for (const query of queries) {
      const searchUrl = new URL("https://api.pexels.com/videos/search");
      searchUrl.searchParams.set("query", query);
      if (!shotQuery) searchUrl.searchParams.set("orientation", orientation);
      searchUrl.searchParams.set("per_page", "8");

      const payload = await this.#fetchJson(searchUrl.toString());
      const videos = Array.isArray(payload?.videos) ? payload.videos : [];
      const fresh = videos.filter(
        (item) => !excluded.has(`video:${item.id}`) && !excluded.has(String(item.id)),
      );
      const pool = fresh.length ? fresh : videos;
      const candidate = shotQuery
        ? (
            await rankPlannedStockCandidates(videos, {
              query: shotQuery,
              requiredTerms,
              excluded,
              aspectRatio,
              minDurationSec,
              fetchFn: this.fetchFn,
              describe: (item) => {
                const file = selectBestVideoFile(item.video_files, aspectRatio);
                return (
                  file && {
                    id: `video:${item.id}`,
                    text: [item.url, item.alt].filter(Boolean).join(" "),
                    width: file.width ?? item.width,
                    height: file.height ?? item.height,
                    duration: item.duration,
                    thumbnail: item.video_pictures?.[0]?.picture ?? item.image,
                  }
                );
              },
            })
          )[0]
        : (pool.find((item) => Number(item.duration ?? 0) >= minDurationSec) ?? pool[0]);
      if (candidate) {
        chosenVideo = candidate;
        matchedQuery = query;
        break;
      }
    }

    if (!chosenVideo) {
      throw new MediaProviderError(`No Pexels stock video found for "${queries[0]}".`, {
        code: "MEDIA_NOT_FOUND",
      });
    }

    const file = selectBestVideoFile(chosenVideo.video_files, aspectRatio);
    if (!file?.link) {
      throw new MediaProviderError("Pexels video record is missing a downloadable MP4 file.", {
        code: "MEDIA_INVALID_RESPONSE",
      });
    }

    const { bytes, mimeType } = await this.#downloadBytes(file.link, "video/mp4");

    return {
      provider: this.name,
      providerAssetId: `video:${chosenVideo.id}`,
      mimeType,
      bytes,
      width: file.width ?? chosenVideo.width ?? undefined,
      height: file.height ?? chosenVideo.height ?? undefined,
      durationSec: chosenVideo.duration ?? undefined,
      license: "Pexels License",
      attribution: chosenVideo.user?.name
        ? `Video by ${chosenVideo.user.name} on Pexels`
        : "Pexels Video",
      isMock: false,
      metadata: {
        isMock: false,
        query: matchedQuery,
        pexelsUrl: chosenVideo.url,
        creator: chosenVideo.user?.name,
        creatorUrl: chosenVideo.user?.url,
        durationSec: chosenVideo.duration,
      },
    };
  }

  async healthCheck() {
    const response = await this.fetchFn("https://api.pexels.com/v1/curated?per_page=1", {
      headers: { Authorization: this.apiKey },
      signal: AbortSignal.timeout(Math.min(this.timeoutMs, 10_000)),
    });
    if (!response.ok) {
      throw new MediaProviderError(`Pexels health check returned HTTP ${response.status}.`, {
        code: "MEDIA_UNAVAILABLE",
        status: response.status,
      });
    }
    return { ok: true, provider: this.name };
  }
}
