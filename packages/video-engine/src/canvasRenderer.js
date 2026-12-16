import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";

export class CanvasRenderError extends Error {
  constructor(message, { code = "CANVAS_RENDER_FAILED", cause } = {}) {
    super(message, { cause });
    this.name = "CanvasRenderError";
    this.code = code;
  }
}

const CHROME_CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

/** Locates an installed Chrome/Edge/Chromium executable for headless Canvas rendering. */
export async function findChromeBinary(preferredPath) {
  const candidates = preferredPath ? [preferredPath, ...CHROME_CANDIDATES] : CHROME_CANDIDATES;
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      await access(candidate);
      return candidate;
    } catch {
      // try next candidate
    }
  }
  return null;
}

function buildCanvasHelpersSource() {
  return `
const helpers = {
  clamp(v, min, max) {
    return Math.min(max, Math.max(min, Number(v) || 0));
  },
  lerp(a, b, p) {
    return a + (b - a) * p;
  },
  easeOut(p) {
    const x = helpers.clamp(p, 0, 1);
    return 1 - Math.pow(1 - x, 3);
  },
  easeInOut(p) {
    const x = helpers.clamp(p, 0, 1);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  },
  progress(t, startSec, endSec) {
    if (endSec <= startSec) return t >= startSec ? 1 : 0;
    return helpers.easeOut((t - startSec) / (endSec - startSec));
  },
  drawGrid(ctx, w, h, spacing = 60, color = "rgba(148,163,184,0.08)") {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    for (let x = 0; x <= w; x += spacing) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y <= h; y += spacing) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    ctx.restore();
  },
  drawRoundRect(ctx, x, y, w, h, r = 16, fill = null, stroke = null, lineWidth = 2) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke && lineWidth > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
    ctx.restore();
  },
  drawArrow(ctx, x1, y1, x2, y2, color = "#38BDF8", lineWidth = 4, headSize = 14) {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - headSize * Math.cos(angle - Math.PI / 6), y2 - headSize * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2 - headSize * Math.cos(angle + Math.PI / 6), y2 - headSize * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  },
  drawNode(ctx, x, y, r = 44, label = "", fill = "#1E293B", stroke = "#38BDF8", textColor = "#F8FAFC", subLabel = "") {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.fillStyle = textColor;
    ctx.font = "700 " + Math.max(20, Math.round(r * 0.72)) + "px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(label), x, y);
    if (subLabel) {
      ctx.fillStyle = "#94A3B8";
      ctx.font = "600 22px Arial, sans-serif";
      ctx.fillText(String(subLabel), x, y + r + 24);
    }
    ctx.restore();
  },
  drawWrappedText(ctx, text, centerX, startY, maxWidth = 840, lineHeight = 52) {
    const words = String(text ?? "").trim().split(/\\s+/u).filter(Boolean);
    const lines = [];
    let line = "";
    for (const word of words) {
      const candidate = line ? line + " " + word : word;
      if (ctx.measureText(candidate).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
    lines.forEach((l, idx) => ctx.fillText(l, centerX, startY + idx * lineHeight));
  }
};
`;
}

function buildHtmlDocument({ renderBody, durationSec, width, height, fps, port }) {
  const safeBody = String(renderBody ?? "").replaceAll("</script", "<\\/script");
  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; connect-src http://127.0.0.1:${port};">
</head>
<body style="margin:0;background:#000;">
<canvas id="stage" width="${width}" height="${height}"></canvas>
<script>
${buildCanvasHelpersSource()}
function renderFrame(ctx, t, duration, width, height, helpers) {
${safeBody}
}
(async () => {
  const canvas = document.getElementById("stage");
  const ctx = canvas.getContext("2d");
  const totalFrames = ${totalFrames};
  const fps = ${fps};
  const duration = ${Number(durationSec).toFixed(4)};
  try {
    for (let i = 0; i < totalFrames; i += 1) {
      const t = i / fps;
      ctx.save();
      renderFrame(ctx, t, duration, ${width}, ${height}, helpers);
      ctx.restore();
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("Canvas toBlob failed."))), "image/jpeg", 0.92);
      });
      const res = await fetch("/frame", { method: "POST", body: blob });
      if (!res.ok) throw new Error("Frame upload failed with HTTP " + res.status);
    }
    await fetch("/done", { method: "POST", body: "ok" });
  } catch (error) {
    await fetch("/error", { method: "POST", body: String(error && error.message ? error.message : error) }).catch(() => {});
  }
})();
</script>
</body>
</html>`;
}

/**
 * Renders deterministic HTML5 Canvas JS animation code in headless Chrome/Edge
 * and encodes the captured 1080x1920 frames directly into an H.264 MP4 via FFmpeg.
 * @param {{
 *   renderBody: string,
 *   durationSec: number,
 *   width?: number,
 *   height?: number,
 *   fps?: number,
 *   ffmpegBin?: string,
 *   chromeBin?: string,
 *   preset?: string,
 *   crf?: number,
 *   timeoutMs?: number,
 * }} params
 */
export async function renderCanvasAnimationToMp4({
  renderBody,
  durationSec,
  width = 1080,
  height = 1920,
  fps = 30,
  ffmpegBin = "ffmpeg",
  chromeBin,
  preset = "veryfast",
  crf = 20,
  timeoutMs = 120_000,
}) {
  const resolvedChrome = await findChromeBinary(chromeBin);
  if (!resolvedChrome) {
    throw new CanvasRenderError(
      "Chrome/Edge headless browser binary was not found for custom Canvas animation rendering.",
      { code: "CANVAS_BROWSER_MISSING" },
    );
  }

  const tempDir = await mkdtemp(path.join(os.tmpdir(), "shorts-canvas-"));
  const profileDir = path.join(tempDir, "chrome-profile");
  const outputPath = path.join(tempDir, "scene.mp4");

  let server;
  let browserChild;
  let ffmpegChild;
  let timer;

  try {
    ffmpegChild = spawn(
      ffmpegBin,
      [
        "-y",
        "-f",
        "image2pipe",
        "-vcodec",
        "mjpeg",
        "-framerate",
        String(fps),
        "-i",
        "-",
        "-c:v",
        "libx264",
        "-preset",
        preset,
        "-crf",
        String(crf),
        "-pix_fmt",
        "yuv420p",
        "-an",
        outputPath,
      ],
      { cwd: tempDir, windowsHide: true, stdio: ["pipe", "ignore", "pipe"] },
    );

    let ffmpegStderr = "";
    ffmpegChild.stderr.on("data", (chunk) => {
      ffmpegStderr = (ffmpegStderr + chunk.toString()).slice(-1_200);
    });
    const ffmpegDone = once(ffmpegChild, "close");

    let pipeChain = Promise.resolve();
    let frameCount = 0;

    const completed = new Promise((resolve, reject) => {
      server = http.createServer((req, res) => {
        if (req.method === "GET" && req.url === "/") {
          const port = server.address().port;
          const html = buildHtmlDocument({ renderBody, durationSec, width, height, fps, port });
          res.writeHead(200, {
            "content-type": "text/html; charset=utf-8",
            "content-security-policy": `default-src 'none'; script-src 'unsafe-inline'; connect-src http://127.0.0.1:${port};`,
          });
          res.end(html);
          return;
        }

        if (req.method === "POST" && req.url === "/frame") {
          const chunks = [];
          req.on("data", (chunk) => chunks.push(chunk));
          req.on("end", () => {
            const frameBuf = Buffer.concat(chunks);
            frameCount += 1;
            pipeChain = pipeChain.then(async () => {
              if (!ffmpegChild.stdin.destroyed && !ffmpegChild.stdin.writableEnded) {
                const ok = ffmpegChild.stdin.write(frameBuf);
                if (!ok) await once(ffmpegChild.stdin, "drain");
              }
            });
            pipeChain
              .then(() => {
                res.writeHead(200);
                res.end("ok");
              })
              .catch((err) => {
                res.writeHead(500);
                res.end("err");
                reject(err);
              });
          });
          return;
        }

        if (req.method === "POST" && req.url === "/done") {
          res.writeHead(200);
          res.end("ok");
          pipeChain.then(() => resolve({ frameCount })).catch(reject);
          return;
        }

        if (req.method === "POST" && req.url === "/error") {
          const chunks = [];
          req.on("data", (chunk) => chunks.push(chunk));
          req.on("end", () => {
            res.writeHead(200);
            res.end("ok");
            const msg = Buffer.concat(chunks).toString("utf8") || "Canvas runtime error.";
            reject(new CanvasRenderError(msg, { code: "CANVAS_RUNTIME_ERROR" }));
          });
          return;
        }

        res.writeHead(404);
        res.end();
      });

      server.on("error", reject);
      server.listen(0, "127.0.0.1", () => {
        const port = server.address().port;
        browserChild = spawn(
          resolvedChrome,
          [
            "--headless=new",
            "--disable-gpu",
            "--no-first-run",
            "--no-default-browser-check",
            `--user-data-dir=${profileDir}`,
            `http://127.0.0.1:${port}/`,
          ],
          { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
        );
        let browserStderr = "";
        browserChild.stderr.on("data", (chunk) => {
          browserStderr = (browserStderr + chunk.toString()).slice(-800);
        });
        browserChild.on("exit", (code) => {
          if (code && code !== 0 && frameCount === 0) {
            reject(
              new CanvasRenderError(
                `Headless browser exited with code ${code}: ${browserStderr || "failed to start"}`,
                { code: "CANVAS_BROWSER_EXIT" },
              ),
            );
          }
        });
      });

      timer = setTimeout(() => {
        reject(
          new CanvasRenderError("Canvas animation capture timed out.", {
            code: "CANVAS_RENDER_TIMEOUT",
          }),
        );
      }, timeoutMs);
    });

    await completed;
    clearTimeout(timer);

    if (ffmpegChild && !ffmpegChild.stdin.destroyed) {
      ffmpegChild.stdin.end();
    }
    const [ffmpegCode] = await ffmpegDone;
    if (ffmpegCode !== 0) {
      throw new CanvasRenderError(`FFmpeg canvas encoding failed: ${ffmpegStderr}`, {
        code: "CANVAS_FFMPEG_ERROR",
      });
    }

    const bytes = await readFile(outputPath);
    return {
      bytes,
      mimeType: "video/mp4",
      width,
      height,
      durationSec,
      frameCount,
    };
  } finally {
    clearTimeout(timer);
    if (server) {
      try {
        server.close();
      } catch {
        // ignore close errors
      }
    }
    if (browserChild && browserChild.exitCode === null) {
      try {
        browserChild.kill();
        await Promise.race([once(browserChild, "exit"), new Promise((r) => setTimeout(r, 1_500))]);
      } catch {
        // ignore kill errors
      }
    }
    if (ffmpegChild && ffmpegChild.exitCode === null) {
      try {
        ffmpegChild.kill();
      } catch {
        // ignore
      }
    }
    try {
      await rm(tempDir, { recursive: true, force: true });
    } catch {
      // Windows Crashpad handles may briefly linger
    }
  }
}
