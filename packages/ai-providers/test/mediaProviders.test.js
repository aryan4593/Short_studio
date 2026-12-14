import test from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import {
  MediaProviderError,
  MockMediaProvider,
  MockTTSProvider,
  PexelsMediaProvider,
  PiperTTSProvider,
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
