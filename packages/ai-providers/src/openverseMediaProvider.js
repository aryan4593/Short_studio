import { MediaProviderError } from "./mediaContract.js";
import { buildPexelsSearchQueries } from "./pexelsMediaProvider.js";

const extensionMimeMap = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

const SUPPORTED_RASTER_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

function mimeFromUrl(url, headerType) {
  const cleanHeader =
    typeof headerType === "string" ? headerType.split(";")[0].trim().toLowerCase() : "";
  if (SUPPORTED_RASTER_MIMES.has(cleanHeader)) {
    return cleanHeader;
  }
  const match = /\.([a-zA-Z0-9]+)(?:$|\?)/u.exec(String(url ?? ""));
  const fromExt = extensionMimeMap[match?.[1]?.toLowerCase()];
  return fromExt ?? (cleanHeader.startsWith("image/") ? cleanHeader : "image/jpeg");
}

function rankCandidates(results, excluded, aspectRatio) {
  const fresh = results.filter((item) => item?.id && !excluded.has(String(item.id)));
  const pool = fresh.length ? fresh : results;
  const preferPortrait = aspectRatio === "9:16";

  return [...pool].sort((a, b) => {
    const aPortrait = Number(a.height ?? 0) >= Number(a.width ?? 0);
    const bPortrait = Number(b.height ?? 0) >= Number(b.width ?? 0);
    const aScore =
      (preferPortrait === aPortrait ? 1_000 : 0) + Math.min(Number(a.width ?? 0), 1_600);
    const bScore =
      (preferPortrait === bPortrait ? 1_000 : 0) + Math.min(Number(b.width ?? 0), 1_600);
    return bScore - aScore;
  });
}

/**
 * Keyless open-licensed stock photo adapter backed by the public Openverse API.
 * Requires no API key and pairs with FFmpeg Ken Burns motion for non-templated videos.
 */
export class OpenverseMediaProvider {
  constructor({
    userAgent = "ShortsStudio/1.0 (https://github.com/aryan4593/Short_studio)",
    timeoutMs = 30_000,
    fetchFn = fetch,
  } = {}) {
    this.name = "openverse";
    this.userAgent = userAgent;
    this.timeoutMs = timeoutMs;
    this.fetchFn = fetchFn;
  }

  async #fetchJson(url) {
    let response;
    try {
      response = await this.fetchFn(url, {
        headers: { "User-Agent": this.userAgent, Accept: "application/json" },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      throw new MediaProviderError("Openverse media search request failed.", {
        code: cause?.name === "TimeoutError" ? "MEDIA_TIMEOUT" : "MEDIA_UNAVAILABLE",
        cause,
      });
    }

    if (!response.ok) {
      throw new MediaProviderError(`Openverse returned HTTP ${response.status}.`, {
        code: response.status === 429 ? "MEDIA_RATE_LIMITED" : "MEDIA_HTTP_ERROR",
        status: response.status,
      });
    }

    return response.json();
  }

  async #tryDownloadCandidate(candidate) {
    const urls = [candidate?.url, candidate?.thumbnail].filter(Boolean);
    for (const url of urls) {
      try {
        const response = await this.fetchFn(url, {
          headers: { "User-Agent": this.userAgent },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (!response.ok) continue;
        const mimeType = mimeFromUrl(url, response.headers?.get?.("content-type"));
        if (!SUPPORTED_RASTER_MIMES.has(mimeType)) continue;
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.byteLength < 100) continue;
        return { bytes, mimeType };
      } catch {
        // try next URL or candidate
      }
    }
    return null;
  }

  async resolveImage({
    description,
    generationRequest,
    aspectRatio = "9:16",
    excludeIds = [],
    fallbackQuery,
  }) {
    const queries = buildPexelsSearchQueries(description, generationRequest, fallbackQuery);
    const excluded = new Set((excludeIds ?? []).map(String));
    const aspectFilter = aspectRatio === "9:16" ? "tall" : "wide";

    for (const query of queries) {
      const searchUrl = new URL("https://api.openverse.org/v1/images/");
      searchUrl.searchParams.set("q", query);
      searchUrl.searchParams.set("aspect_ratio", aspectFilter);
      searchUrl.searchParams.set("extension", "jpg,png,webp");
      searchUrl.searchParams.set("page_size", "12");

      let payload = await this.#fetchJson(searchUrl.toString());
      let results = Array.isArray(payload?.results) ? payload.results : [];

      if (!results.length) {
        const broadUrl = new URL("https://api.openverse.org/v1/images/");
        broadUrl.searchParams.set("q", query);
        broadUrl.searchParams.set("page_size", "12");
        payload = await this.#fetchJson(broadUrl.toString());
        results = Array.isArray(payload?.results) ? payload.results : [];
      }

      if (!results.length) continue;

      const ranked = rankCandidates(results, excluded, aspectRatio).slice(0, 5);
      for (const candidate of ranked) {
        const downloaded = await this.#tryDownloadCandidate(candidate);
        if (!downloaded) continue;

        const licenseLabel = candidate.license
          ? `CC ${String(candidate.license).toUpperCase()}${candidate.license_version ? ` ${candidate.license_version}` : ""}`
          : "Openverse License";

        return {
          provider: this.name,
          providerAssetId: String(candidate.id),
          mimeType: downloaded.mimeType,
          bytes: downloaded.bytes,
          width: candidate.width ?? undefined,
          height: candidate.height ?? undefined,
          license: licenseLabel,
          attribution: candidate.creator
            ? `Photo by ${candidate.creator} (Openverse)`
            : "Openverse",
          isMock: false,
          metadata: {
            isMock: false,
            query,
            title: candidate.title,
            landingUrl: candidate.foreign_landing_url,
            creator: candidate.creator,
            license: licenseLabel,
          },
        };
      }
    }

    throw new MediaProviderError(`No Openverse image found for "${queries[0]}".`, {
      code: "MEDIA_NOT_FOUND",
    });
  }

  async healthCheck() {
    const response = await this.fetchFn(
      "https://api.openverse.org/v1/images/?q=nature&page_size=1",
      {
        headers: { "User-Agent": this.userAgent, Accept: "application/json" },
        signal: AbortSignal.timeout(Math.min(this.timeoutMs, 10_000)),
      },
    );
    if (!response.ok) {
      throw new MediaProviderError(`Openverse health check returned HTTP ${response.status}.`, {
        code: "MEDIA_UNAVAILABLE",
        status: response.status,
      });
    }
    return { ok: true, provider: this.name };
  }
}
