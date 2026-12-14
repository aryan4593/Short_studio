import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { TTSProviderError } from "./mediaContract.js";
import { parseWavInfo } from "./wav.js";

function runPiperProcess(binPath, args, inputText, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      binPath,
      args,
      { timeout: timeoutMs, windowsHide: true },
      (error, _stdout, stderr) => {
        if (error) {
          reject(
            new TTSProviderError(`Piper TTS failed: ${stderr?.trim() || error.message}`, {
              code: error.killed ? "TTS_TIMEOUT" : "TTS_EXECUTION_FAILED",
              cause: error,
            }),
          );
          return;
        }
        resolve();
      },
    );
    child.stdin.end(inputText, "utf8");
  });
}

/** Local neural TTS adapter backed by the Piper CLI binary and an ONNX voice model. */
export class PiperTTSProvider {
  constructor({
    binPath = "piper",
    modelPath,
    defaultVoice = "en_US-lessac-medium",
    timeoutMs = 60_000,
    execFn = runPiperProcess,
  } = {}) {
    if (!modelPath) {
      throw new Error("PIPER_MODEL_PATH is required for PiperTTSProvider.");
    }
    this.name = "piper";
    this.binPath = binPath;
    this.modelPath = modelPath;
    this.defaultVoice = defaultVoice;
    this.timeoutMs = timeoutMs;
    this.execFn = execFn;
  }

  async synthesize({ text, voice, language = "English" }) {
    const cleaned = String(text ?? "").trim();
    if (!cleaned) {
      throw new TTSProviderError("Cannot synthesize empty narration text.", {
        code: "TTS_EMPTY_INPUT",
      });
    }

    const tempDir = await mkdtemp(path.join(os.tmpdir(), "shorts-piper-"));
    const outputFile = path.join(tempDir, `${randomUUID()}.wav`);
    const chosenVoice = voice || this.defaultVoice;

    try {
      await this.execFn(
        this.binPath,
        ["--model", this.modelPath, "--output_file", outputFile],
        cleaned,
        this.timeoutMs,
      );
      const audioBytes = await readFile(outputFile);
      const wavInfo = parseWavInfo(audioBytes);
      return {
        provider: this.name,
        voice: chosenVoice,
        mimeType: "audio/wav",
        audioBytes,
        durationMs: wavInfo.durationMs,
        sampleRate: wavInfo.sampleRate,
        isMock: false,
        metadata: {
          isMock: false,
          language,
          modelPath: path.basename(this.modelPath),
          byteRate: wavInfo.byteRate,
        },
      };
    } catch (error) {
      if (error instanceof TTSProviderError) throw error;
      throw new TTSProviderError("Piper TTS output could not be read.", {
        code: "TTS_OUTPUT_INVALID",
        cause: error,
      });
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  }

  async healthCheck() {
    await new Promise((resolve, reject) => {
      execFile(this.binPath, ["--help"], { timeout: 5_000, windowsHide: true }, (error) => {
        if (error) {
          reject(
            new TTSProviderError(`Piper binary is unavailable at "${this.binPath}".`, {
              code: "TTS_UNAVAILABLE",
              cause: error,
            }),
          );
          return;
        }
        resolve();
      });
    });
    return { ok: true, provider: this.name };
  }
}
