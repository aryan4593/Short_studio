import { createHash } from "node:crypto";

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/** Deterministic, visibly test-only image placeholder provider producing 9:16 SVGs. */
export class MockMediaProvider {
  constructor() {
    this.name = "mock-media";
  }

  async resolveImage({ description, generationRequest, style = "colorful-educational" }) {
    const promptText = generationRequest || description || "Scene visual";
    const digest = createHash("sha256").update(`${style}:${promptText}`).digest("hex").slice(0, 12);
    const label = escapeXml(promptText.slice(0, 72));
    const svg = [
      '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">',
      "<defs>",
      '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">',
      '<stop offset="0%" stop-color="#171929"/>',
      '<stop offset="100%" stop-color="#2b2147"/>',
      "</linearGradient>",
      "</defs>",
      '<rect width="1080" height="1920" fill="url(#bg)"/>',
      '<rect x="72" y="140" width="936" height="1640" rx="36" fill="none" stroke="#8b5cf6" stroke-opacity="0.45" stroke-width="4"/>',
      '<text x="540" y="880" text-anchor="middle" fill="#c4b5fd" font-family="sans-serif" font-size="38" font-weight="700">TEST MOCK ASSET</text>',
      `<text x="540" y="960" text-anchor="middle" fill="#f4f4f5" font-family="sans-serif" font-size="30">${label}</text>`,
      `<text x="540" y="1030" text-anchor="middle" fill="#a1a1aa" font-family="monospace" font-size="22">id: mock-${digest}</text>`,
      "</svg>",
    ].join("");

    return {
      provider: this.name,
      providerAssetId: `mock-img-${digest}`,
      mimeType: "image/svg+xml",
      bytes: Buffer.from(svg, "utf8"),
      width: 1080,
      height: 1920,
      license: "Test-only generated placeholder",
      attribution: "MockMediaProvider (test output only)",
      isMock: true,
      metadata: {
        isMock: true,
        style,
        description,
      },
    };
  }

  async healthCheck() {
    return { ok: true, provider: this.name };
  }
}
