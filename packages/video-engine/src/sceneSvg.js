function escapeXml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

const fontSizes = {
  xs: 26,
  sm: 32,
  md: 38,
  lg: 46,
  xl: 56,
  "2xl": 68,
  "3xl": 88,
};

function wrapLines(text, maxCharsPerLine = 28) {
  const words = String(text ?? "")
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
  if (!words.length) return [""];
  const lines = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > maxCharsPerLine && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 6);
}

function toDataUri(assetBytes, mimeType) {
  if (!assetBytes) return null;
  const buffer = Buffer.isBuffer(assetBytes) ? assetBytes : Buffer.from(assetBytes);
  return `data:${mimeType || "image/png"};base64,${buffer.toString("base64")}`;
}

function renderBackgroundLayer(background, palette, width, height, resolvedAssetBuffers) {
  const fallbackBg = palette?.background ?? "#101522";
  if (!background) return `<rect width="${width}" height="${height}" fill="${fallbackBg}"/>`;

  if (background.type === "solid") {
    return `<rect width="${width}" height="${height}" fill="${escapeXml(background.color)}"/>`;
  }
  if (background.type === "gradient") {
    return [
      `<defs><linearGradient id="sceneBgGrad" x1="0" y1="0" x2="1" y2="1">`,
      `<stop offset="0%" stop-color="${escapeXml(background.startColor)}"/>`,
      `<stop offset="100%" stop-color="${escapeXml(background.endColor)}"/>`,
      `</linearGradient></defs>`,
      `<rect width="${width}" height="${height}" fill="url(#sceneBgGrad)"/>`,
    ].join("");
  }
  if (background.type === "image") {
    const storageId = background.asset?.storageAssetId;
    const assetEntry = storageId ? resolvedAssetBuffers?.get(storageId) : null;
    const uri = assetEntry ? toDataUri(assetEntry.bytes, assetEntry.mimeType) : null;
    const overlayOpacity = background.overlayOpacity ?? 0.35;
    const overlayColor = background.overlayColor ?? fallbackBg;
    return [
      `<rect width="${width}" height="${height}" fill="${fallbackBg}"/>`,
      uri
        ? `<image href="${uri}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/>`
        : "",
      `<rect width="${width}" height="${height}" fill="${escapeXml(overlayColor)}" fill-opacity="${overlayOpacity}"/>`,
    ].join("");
  }
  if (background.type === "layered" && Array.isArray(background.layers)) {
    return background.layers
      .slice()
      .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
      .map((layer) => renderBackgroundLayer(layer, palette, width, height, resolvedAssetBuffers))
      .join("");
  }
  const baseColor = background.baseColor ?? background.backgroundColor ?? fallbackBg;
  return `<rect width="${width}" height="${height}" fill="${escapeXml(baseColor)}"/>`;
}

function renderElement(element, palette, width, height, resolvedAssetBuffers) {
  const cx = ((element.position?.x ?? 50) / 100) * width;
  const cy = ((element.position?.y ?? 50) / 100) * height;
  const ew = ((element.dimensions?.width ?? 40) / 100) * width;
  const eh = ((element.dimensions?.height ?? 16) / 100) * height;
  const left = cx - ew / 2;
  const top = cy - eh / 2;

  if (element.type === "shape") {
    const fill = escapeXml(element.style?.fill ?? palette.primary ?? "#6478FF");
    const opacity = element.style?.opacity ?? 0.25;
    const stroke = element.style?.stroke ? ` stroke="${escapeXml(element.style.stroke)}"` : "";
    const strokeW = element.style?.strokeWidth ?? 0;
    if (element.shape === "circle" || element.shape === "ellipse") {
      return `<ellipse cx="${cx}" cy="${cy}" rx="${ew / 2}" ry="${eh / 2}" fill="${fill}" fill-opacity="${opacity}"${stroke} stroke-width="${strokeW}"/>`;
    }
    return `<rect x="${left}" y="${top}" width="${ew}" height="${eh}" rx="24" fill="${fill}" fill-opacity="${opacity}"${stroke} stroke-width="${strokeW}"/>`;
  }

  if (element.type === "text") {
    const sizePx = fontSizes[element.style?.size] ?? 42;
    const color = escapeXml(element.style?.color ?? palette.foreground ?? "#F5F7FF");
    const weight = element.style?.weight === "bold" ? "700" : "600";
    const maxChars = Math.max(12, Math.floor(ew / (sizePx * 0.55)));
    const lines = wrapLines(element.content, maxChars);
    const lineHeight = Math.round(sizePx * 1.24);
    const startY = cy - ((lines.length - 1) * lineHeight) / 2 + sizePx * 0.35;
    const textLines = lines
      .map(
        (line, idx) =>
          `<text x="${cx}" y="${startY + idx * lineHeight}" text-anchor="middle" fill="${color}" font-family="Arial, Helvetica, sans-serif" font-size="${sizePx}" font-weight="${weight}">${escapeXml(line)}</text>`,
      )
      .join("");
    if (element.style?.backgroundColor) {
      return `<rect x="${left}" y="${top}" width="${ew}" height="${eh}" rx="18" fill="${escapeXml(element.style.backgroundColor)}" fill-opacity="0.88"/>${textLines}`;
    }
    return textLines;
  }

  if (element.type === "image" || element.type === "background") {
    const storageId = element.asset?.storageAssetId;
    const assetEntry = storageId ? resolvedAssetBuffers?.get(storageId) : null;
    const uri = assetEntry ? toDataUri(assetEntry.bytes, assetEntry.mimeType) : null;
    const opacity = element.style?.opacity ?? 1;
    if (uri) {
      return `<image href="${uri}" x="${left}" y="${top}" width="${ew}" height="${eh}" opacity="${opacity}" preserveAspectRatio="xMidYMid slice"/>`;
    }
    return `<rect x="${left}" y="${top}" width="${ew}" height="${eh}" rx="20" fill="${escapeXml(palette.primary ?? "#6478FF")}" fill-opacity="0.22" stroke="${escapeXml(palette.accent ?? "#3DD6C6")}" stroke-width="2"/>`;
  }

  if (element.type === "icon") {
    const color = escapeXml(element.style?.color ?? palette.accent ?? "#3DD6C6");
    const radius = Math.min(ew, eh) * 0.34;
    const label = element.label
      ? `<text x="${cx}" y="${cy + radius + 36}" text-anchor="middle" fill="${escapeXml(palette.foreground ?? "#F5F7FF")}" font-family="Arial, sans-serif" font-size="30" font-weight="600">${escapeXml(element.label)}</text>`
      : "";
    return [
      `<circle cx="${cx}" cy="${cy - 10}" r="${radius}" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="5"/>`,
      `<text x="${cx}" y="${cy}" text-anchor="middle" fill="${color}" font-family="Arial, sans-serif" font-size="26" font-weight="700">${escapeXml(element.iconName.toUpperCase().slice(0, 12))}</text>`,
      label,
    ].join("");
  }

  if (element.type === "diagram") {
    const nodes = element.nodes ?? [];
    const nodeColor = escapeXml(element.style?.nodeColor ?? palette.primary ?? "#6478FF");
    const labelColor = escapeXml(element.style?.labelColor ?? palette.foreground ?? "#F5F7FF");
    const edgeColor = escapeXml(element.style?.edgeColor ?? palette.accent ?? "#3DD6C6");
    const count = Math.max(1, nodes.length);
    const stepY = eh / count;
    const cardH = Math.min(110, stepY * 0.72);
    const cardW = Math.min(ew * 0.88, 760);
    return nodes
      .map((node, index) => {
        const ny = top + stepY * (index + 0.5);
        const connector =
          index < nodes.length - 1
            ? `<line x1="${cx}" y1="${ny + cardH / 2}" x2="${cx}" y2="${ny + stepY - cardH / 2}" stroke="${edgeColor}" stroke-width="4"/>`
            : "";
        return [
          connector,
          `<rect x="${cx - cardW / 2}" y="${ny - cardH / 2}" width="${cardW}" height="${cardH}" rx="18" fill="${nodeColor}" fill-opacity="0.22" stroke="${nodeColor}" stroke-width="3"/>`,
          `<text x="${cx}" y="${ny + 10}" text-anchor="middle" fill="${labelColor}" font-family="Arial, sans-serif" font-size="30" font-weight="600">${escapeXml(node.label.slice(0, 34))}</text>`,
        ].join("");
      })
      .join("");
  }

  if (element.type === "device") {
    const frameColor = escapeXml(element.style?.frameColor ?? "#1E2235");
    const screenColor = escapeXml(element.style?.screenColor ?? palette.background ?? "#101522");
    const fg = escapeXml(palette.foreground ?? "#F5F7FF");
    return [
      `<rect x="${left}" y="${top}" width="${ew}" height="${eh}" rx="42" fill="${frameColor}" stroke="${escapeXml(palette.accent ?? "#3DD6C6")}" stroke-width="4"/>`,
      `<rect x="${left + 20}" y="${top + 48}" width="${Math.max(40, ew - 40)}" height="${Math.max(40, eh - 96)}" rx="24" fill="${screenColor}"/>`,
      `<text x="${cx}" y="${top + 130}" text-anchor="middle" fill="${fg}" font-family="Arial, sans-serif" font-size="36" font-weight="700">${escapeXml(element.screen?.title ?? "")}</text>`,
      `<text x="${cx}" y="${top + 195}" text-anchor="middle" fill="${fg}" font-family="Arial, sans-serif" font-size="26" opacity="0.85">${escapeXml((element.screen?.text ?? "").slice(0, 40))}</text>`,
    ].join("");
  }

  if (element.type === "map" || element.type === "chart") {
    const fg = escapeXml(palette.foreground ?? "#F5F7FF");
    const accent = escapeXml(palette.accent ?? "#3DD6C6");
    return [
      `<rect x="${left}" y="${top}" width="${ew}" height="${eh}" rx="24" fill="${accent}" fill-opacity="0.14" stroke="${accent}" stroke-width="3"/>`,
      `<text x="${cx}" y="${cy}" text-anchor="middle" fill="${fg}" font-family="Arial, sans-serif" font-size="34" font-weight="700">${escapeXml(element.region ?? element.title ?? element.type.toUpperCase())}</text>`,
    ].join("");
  }

  return "";
}

/**
 * Renders a Phase 3A VisualComposition into a self-contained 1080x1920 vertical SVG frame.
 * @param {{
 *   composition: Record<string, any>,
 *   scene?: { sceneNumber?: number, narration?: string },
 *   width?: number,
 *   height?: number,
 *   resolvedAssetBuffers?: Map<string, { bytes: Buffer, mimeType: string }>,
 * }} input
 */
export function renderCompositionToSvg({
  composition,
  width = 1080,
  height = 1920,
  resolvedAssetBuffers = new Map(),
}) {
  const palette = composition.visualContinuity?.palette ?? {
    background: "#101522",
    foreground: "#F5F7FF",
    primary: "#6478FF",
    accent: "#3DD6C6",
  };
  const bg = renderBackgroundLayer(
    composition.background,
    palette,
    width,
    height,
    resolvedAssetBuffers,
  );
  const elements = [...(composition.elements ?? [])]
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
    .map((el) => renderElement(el, palette, width, height, resolvedAssetBuffers))
    .join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    bg,
    elements,
    `</svg>`,
  ].join("");
}
