import { MediaProviderError } from "./mediaContract.js";

const extensionMimeMap = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

function mimeFromUrl(url, headerType) {
  if (typeof headerType === "string" && headerType.startsWith("image/")) {
    return headerType.split(";")[0].trim().toLowerCase();
  }
  const match = /\.([a-zA-Z0-9]+)(?:$|\?)/u.exec(url);
  return extensionMimeMap[match?.[1]?.toLowerCase()] ?? "image/jpeg";
}

/** Licensed stock photo adapter backed by the Pexels Search API. */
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

  async resolveImage({ description, generationRequest, aspectRatio = "9:16" }) {
    const query = (description || generationRequest || "abstract background").slice(0, 120);
    const orientation = aspectRatio === "9:16" ? "portrait" : "landscape";
    const searchUrl = new URL("https://api.pexels.com/v1/search");
    searchUrl.searchParams.set("query", query);
    searchUrl.searchParams.set("orientation", orientation);
    searchUrl.searchParams.set("per_page", "3");

    let searchResponse;
    try {
      searchResponse = await this.fetchFn(searchUrl.toString(), {
        headers: { Authorization: this.apiKey },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      throw new MediaProviderError("Pexels media search request failed.", {
        code: cause?.name === "TimeoutError" ? "MEDIA_TIMEOUT" : "MEDIA_UNAVAILABLE",
        cause,
      });
    }

    if (!searchResponse.ok) {
      throw new MediaProviderError(`Pexels returned HTTP ${searchResponse.status}.`, {
        code:
          searchResponse.status === 401 || searchResponse.status === 403
            ? "MEDIA_AUTH_ERROR"
            : searchResponse.status === 429
              ? "MEDIA_RATE_LIMITED"
              : "MEDIA_HTTP_ERROR",
        status: searchResponse.status,
      });
    }

    const payload = await searchResponse.json();
    const photo = payload?.photos?.[0];
    if (!photo) {
      throw new MediaProviderError(`No Pexels stock photo found for "${query}".`, {
        code: "MEDIA_NOT_FOUND",
      });
    }

    const imageUrl =
      photo.src?.portrait || photo.src?.large2x || photo.src?.large || photo.src?.original;
    if (!imageUrl) {
      throw new MediaProviderError("Pexels photo record is missing an image URL.", {
        code: "MEDIA_INVALID_RESPONSE",
      });
    }

    let downloadResponse;
    try {
      downloadResponse = await this.fetchFn(imageUrl, {
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      throw new MediaProviderError("Failed to download selected Pexels image.", {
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
    const mimeType = mimeFromUrl(imageUrl, downloadResponse.headers?.get?.("content-type"));

    return {
      provider: this.name,
      providerAssetId: String(photo.id),
      mimeType,
      bytes,
      width: photo.width ?? undefined,
      height: photo.height ?? undefined,
      license: "Pexels License",
      attribution: photo.photographer ? `Photo by ${photo.photographer} on Pexels` : "Pexels",
      isMock: false,
      metadata: {
        isMock: false,
        query,
        pexelsUrl: photo.url,
        photographer: photo.photographer,
        photographerUrl: photo.photographer_url,
        alt: photo.alt,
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
