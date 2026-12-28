import test from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import {
  MediaProviderError,
  MockMediaProvider,
  MockTTSProvider,
  OpenverseMediaProvider,
  PexelsMediaProvider,
  PiperTTSProvider,
  PixabayMediaProvider,
  buildPexelsSearchQueries,
  createPcmWavBuffer,
  parseWavInfo,
} from "../src/index.js";

test("MockMediaProvider produces deterministic test-labeled 9:16 SVG bytes", async () => {
  const provider = new MockMediaProvider();
  const asset = await provider.resolveImage({
    description: "Spiral galaxy over desert",
    style: "cinematic",
  });
  assert.equal(asset.provider, "mock-media");
  assert.equal(asset.mimeType, "image/svg+xml");
  assert.equal(asset.isMock, true);
  assert.match(asset.bytes.toString("utf8"), /TEST MOCK ASSET/u);
});

test("PexelsMediaProvider searches portrait stock photos and downloads image bytes", async () => {
  const requested = [];
  const provider = new PexelsMediaProvider({
    apiKey: "pexels-secret-key",
    fetchFn: async (url, init = {}) => {
      requested.push({ url, headers: init.headers });
      if (String(url).startsWith("https://api.pexels.com/")) {
        return new Response(
          JSON.stringify({
            photos: [
              {
                id: 98765,
                width: 1080,
                height: 1920,
                url: "https://www.pexels.com/photo/98765",
                photographer: "Alex Rivera",
                photographer_url: "https://www.pexels.com/@alex",
                alt: "Deep space nebula",
                src: { portrait: "https://images.pexels.com/photos/98765/nebula.jpeg" },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    },
  });

  const asset = await provider.resolveImage({ description: "Deep space nebula" });
  assert.equal(requested.length, 2);
  assert.equal(requested[0].headers.Authorization, "pexels-secret-key");
  assert.match(requested[0].url, /orientation=portrait/u);
  assert.equal(asset.provider, "pexels");
  assert.equal(asset.providerAssetId, "98765");
  assert.equal(asset.mimeType, "image/jpeg");
  assert.equal(asset.attribution, "Photo by Alex Rivera on Pexels");
  assert.equal(asset.bytes.byteLength, 4);
});

test("PexelsMediaProvider classifies auth errors cleanly", async () => {
  const provider = new PexelsMediaProvider({
    apiKey: "bad-key",
    fetchFn: async () => new Response("Unauthorized", { status: 401 }),
  });

  await assert.rejects(
    provider.resolveImage({ description: "Space" }),
    (error) => error instanceof MediaProviderError && error.code === "MEDIA_AUTH_ERROR",
  );
});

test("MockTTSProvider generates valid RIFF WAV audio matching target duration", async () => {
  const provider = new MockTTSProvider();
  const output = await provider.synthesize({
    text: "Black holes bend space and time around them.",
    targetDurationSec: 4,
  });
  assert.equal(output.provider, "mock-tts");
  assert.equal(output.mimeType, "audio/wav");
  assert.equal(output.durationMs, 4_000);
  assert.equal(output.isMock, true);
  const info = parseWavInfo(output.audioBytes);
  assert.equal(info.sampleRate, 16_000);
  assert.equal(info.durationMs, 4_000);
});

test("PiperTTSProvider invokes Piper CLI and parses generated WAV duration", async () => {
  let capturedArgs = null;
  let capturedInput = null;
  const provider = new PiperTTSProvider({
    binPath: "/usr/local/bin/piper",
    modelPath: "/models/en_US-lessac-medium.onnx",
    execFn: async (_bin, args, inputText) => {
      capturedArgs = args;
      capturedInput = inputText;
      const outIndex = args.indexOf("--output_file");
      const outFile = args[outIndex + 1];
      await writeFile(outFile, createPcmWavBuffer({ durationMs: 2_500, sampleRate: 22_050 }));
    },
  });

  const output = await provider.synthesize({ text: "Hello Shorts Studio." });
  assert.equal(capturedInput, "Hello Shorts Studio.");
  assert.ok(capturedArgs.includes("--model"));
  assert.equal(output.provider, "piper");
  assert.equal(output.sampleRate, 22_050);
  assert.equal(output.durationMs, 2_500);
  assert.equal(output.isMock, false);
});

test("buildPexelsSearchQueries strips camera jargon and returns broader fallback queries", () => {
  const queries = buildPexelsSearchQueries(
    "Slow aerial drone shot sweeping over turquoise Goa beach coastline at golden sunset",
    undefined,
    "Goa Beach Cinematic",
  );
  assert.ok(queries.length >= 2);
  assert.match(queries[0], /goa/u);
  assert.doesNotMatch(queries[0], /\b(drone|shot|sweeping|aerial)\b/u);
});

test("PexelsMediaProvider.resolveVideo picks portrait MP4 and respects excludeIds", async () => {
  const requested = [];
  const provider = new PexelsMediaProvider({
    apiKey: "pexels-secret-key",
    fetchFn: async (url) => {
      requested.push(String(url));
      if (String(url).startsWith("https://api.pexels.com/videos/search")) {
        return new Response(
          JSON.stringify({
            videos: [
              {
                id: 111,
                duration: 6,
                width: 1080,
                height: 1920,
                url: "https://www.pexels.com/video/111",
                user: { name: "Skip Creator" },
                video_files: [
                  {
                    id: 1,
                    width: 1080,
                    height: 1920,
                    file_type: "video/mp4",
                    link: "https://videos.pexels.com/111.mp4",
                  },
                ],
              },
              {
                id: 222,
                duration: 8,
                width: 1080,
                height: 1920,
                url: "https://www.pexels.com/video/222",
                user: { name: "Goa Filmmaker" },
                video_files: [
                  {
                    id: 2,
                    width: 1080,
                    height: 1920,
                    file_type: "video/mp4",
                    link: "https://videos.pexels.com/222-hd.mp4",
                  },
                  {
                    id: 3,
                    width: 540,
                    height: 960,
                    file_type: "video/mp4",
                    link: "https://videos.pexels.com/222-sd.mp4",
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(Uint8Array.from([0, 0, 0, 24, 102, 116, 121, 112]), {
        status: 200,
        headers: { "content-type": "video/mp4" },
      });
    },
  });

  const clip = await provider.resolveVideo({
    description: "Golden sunset waves crashing on Goa palm beach",
    excludeIds: ["video:111"],
  });
  assert.match(requested[0], /\/videos\/search\?/u);
  assert.match(requested[0], /orientation=portrait/u);
  assert.equal(requested[1], "https://videos.pexels.com/222-hd.mp4");
  assert.equal(clip.providerAssetId, "video:222");
  assert.equal(clip.mimeType, "video/mp4");
  assert.equal(clip.attribution, "Video by Goa Filmmaker on Pexels");
});

test("PixabayMediaProvider.resolveVideo picks portrait MP4 and respects excludeIds", async () => {
  const requested = [];
  const provider = new PixabayMediaProvider({
    apiKey: "pixabay-secret-key",
    fetchFn: async (url) => {
      requested.push(String(url));
      if (String(url).startsWith("https://pixabay.com/api/videos/")) {
        return new Response(
          JSON.stringify({
            hits: [
              {
                id: 501,
                duration: 7,
                user: "OldUser",
                pageURL: "https://pixabay.com/videos/501/",
                videos: {
                  medium: { width: 720, height: 1280, url: "https://cdn.pixabay.com/501.mp4" },
                },
              },
              {
                id: 502,
                duration: 9,
                user: "BeachCinematographer",
                pageURL: "https://pixabay.com/videos/502/",
                videos: {
                  large: { width: 1080, height: 1920, url: "https://cdn.pixabay.com/502-hd.mp4" },
                  small: { width: 540, height: 960, url: "https://cdn.pixabay.com/502-sd.mp4" },
                },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(Uint8Array.from([0, 0, 0, 24, 102, 116, 121, 112]), {
        status: 200,
        headers: { "content-type": "video/mp4" },
      });
    },
  });

  const clip = await provider.resolveVideo({
    description: "Goa beach sunset palm trees",
    excludeIds: ["video:501"],
  });
  assert.match(requested[0], /^https:\/\/pixabay\.com\/api\/videos\/\?/u);
  assert.match(requested[0], /key=pixabay-secret-key/u);
  assert.equal(requested[1], "https://cdn.pixabay.com/502-hd.mp4");
  assert.equal(clip.provider, "pixabay");
  assert.equal(clip.providerAssetId, "video:502");
  assert.equal(clip.mimeType, "video/mp4");
  assert.equal(clip.attribution, "Video by BeachCinematographer on Pixabay");
});

test("PixabayMediaProvider.resolveImage searches vertical photos and downloads bytes", async () => {
  const requested = [];
  const provider = new PixabayMediaProvider({
    apiKey: "pixabay-secret-key",
    fetchFn: async (url) => {
      requested.push(String(url));
      if (String(url).startsWith("https://pixabay.com/api/")) {
        return new Response(
          JSON.stringify({
            hits: [
              {
                id: 888,
                imageWidth: 1080,
                imageHeight: 1920,
                user: "CoastalPhoto",
                pageURL: "https://pixabay.com/photos/888/",
                tags: "goa, beach, sunset",
                largeImageURL: "https://cdn.pixabay.com/888.jpg",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    },
  });

  const img = await provider.resolveImage({ description: "Goa coastline sunset" });
  assert.match(requested[0], /orientation=vertical/u);
  assert.equal(img.provider, "pixabay");
  assert.equal(img.providerAssetId, "888");
  assert.equal(img.mimeType, "image/jpeg");
  assert.equal(img.attribution, "Photo by CoastalPhoto on Pixabay");
});

test("OpenverseMediaProvider searches tall photos without an API key and falls back across broken hosts", async () => {
  const requested = [];
  const provider = new OpenverseMediaProvider({
    fetchFn: async (url) => {
      const urlStr = String(url);
      requested.push(urlStr);
      if (urlStr.startsWith("https://api.openverse.org/v1/images/")) {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: "ov-skip",
                width: 800,
                height: 1200,
                url: "https://example.com/skip.jpg",
              },
              {
                id: "ov-broken",
                width: 900,
                height: 1400,
                url: "https://example.com/broken.jpg",
                thumbnail: "https://api.openverse.org/v1/images/ov-broken/thumb/",
                creator: "Goa Explorer",
                license: "by",
                license_version: "4.0",
                foreign_landing_url: "https://example.com/landing",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (urlStr === "https://example.com/broken.jpg") {
        return new Response("Not Found", { status: 404 });
      }
      return new Response(new Uint8Array(256).fill(0xff), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    },
  });

  const asset = await provider.resolveImage({
    description: "Goa palm beach sunset",
    excludeIds: ["ov-skip"],
  });
  assert.match(requested[0], /aspect_ratio=tall/u);
  assert.equal(asset.provider, "openverse");
  assert.equal(asset.providerAssetId, "ov-broken");
  assert.equal(asset.mimeType, "image/jpeg");
  assert.equal(asset.license, "CC BY 4.0");
  assert.equal(asset.attribution, "Photo by Goa Explorer (Openverse)");
});

test("OpenverseMediaProvider searches Commons when Openverse has no match", async () => {
  const requests = [];
  const provider = new OpenverseMediaProvider({
    fetchFn: async (url) => {
      const address = String(url);
      requests.push(address);
      if (address.includes("api.openverse.org")) return Response.json({ results: [] });
      if (address.includes("commons.wikimedia.org/w/api.php")) {
        return Response.json({
          query: {
            pages: {
              9: {
                pageid: 9,
                title: "File:Garden.jpg",
                imageinfo: [
                  {
                    mime: "image/jpeg",
                    width: 1200,
                    height: 1800,
                    thumburl: "https://upload.wikimedia.org/garden.jpg",
                    extmetadata: { LicenseShortName: { value: "CC BY 4.0" } },
                  },
                ],
              },
            },
          },
        });
      }
      return new Response(new Uint8Array(256).fill(1), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    },
  });
  const asset = await provider.resolveImage({ description: "garden" });
  assert.equal(asset.provider, "wikimedia-commons");
  assert.ok(requests.some((url) => url.includes("api.openverse.org")));
  assert.ok(requests.some((url) => url.includes("commons.wikimedia.org/w/api.php")));
});

test("OpenverseMediaProvider uses licensed Commons images after a daily search limit", async () => {
  const requests = [];
  const provider = new OpenverseMediaProvider({
    fetchFn: async (url) => {
      const address = String(url);
      requests.push(address);
      if (address.includes("api.openverse.org")) {
        return new Response("", { status: 429, headers: { "Retry-After": "900" } });
      }
      if (address.includes("commons.wikimedia.org/w/api.php")) {
        return Response.json({
          query: {
            pages: {
              7: {
                pageid: 7,
                title: "File:Garden.jpg",
                imageinfo: [
                  {
                    mime: "image/jpeg",
                    width: 1200,
                    height: 1800,
                    thumbwidth: 800,
                    thumbheight: 1200,
                    thumburl: "https://upload.wikimedia.org/garden.jpg",
                    descriptionurl: "https://commons.wikimedia.org/wiki/File:Garden.jpg",
                    extmetadata: { LicenseShortName: { value: "CC BY-SA 4.0" } },
                  },
                ],
              },
            },
          },
        });
      }
      return new Response(new Uint8Array(256).fill(1), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    },
  });
  const first = await provider.resolveImage({ description: "garden" });
  const second = await provider.resolveImage({ description: "garden" });
  assert.equal(first.provider, "wikimedia-commons");
  assert.equal(first.license, "CC BY-SA 4.0");
  assert.equal(first.metadata.landingUrl, "https://commons.wikimedia.org/wiki/File:Garden.jpg");
  assert.equal(requests.filter((url) => url.includes("api.openverse.org")).length, 1);
  assert.equal(second.providerAssetId, "7");
});

test("OpenverseMediaProvider broadens Commons searches and accepts CC0 images", async () => {
  const searches = [];
  const provider = new OpenverseMediaProvider({
    fetchFn: async (url) => {
      const address = String(url);
      if (address.includes("commons.wikimedia.org/w/api.php")) {
        const query = new URL(address).searchParams.get("gsrsearch");
        searches.push(query);
        if (query !== "glass filetype:bitmap") return Response.json({ query: { pages: {} } });
        return Response.json({
          query: {
            pages: {
              8: {
                pageid: 8,
                title: "File:Glass.jpg",
                imageinfo: [
                  {
                    mime: "image/jpeg",
                    width: 1200,
                    height: 1800,
                    thumburl: "https://upload.wikimedia.org/glass.jpg",
                    descriptionurl: "https://commons.wikimedia.org/wiki/File:Glass.jpg",
                    extmetadata: { LicenseShortName: { value: "CC0" } },
                  },
                ],
              },
            },
          },
        });
      }
      return new Response(new Uint8Array(256).fill(1), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    },
  });
  const asset = await provider.resolveImage({ description: "A floating city made of glass" });
  assert.equal(asset.provider, "wikimedia-commons");
  assert.equal(asset.license, "CC0");
  assert.ok(searches.length > 2);
  assert.equal(searches.at(-1), "glass filetype:bitmap");
});
