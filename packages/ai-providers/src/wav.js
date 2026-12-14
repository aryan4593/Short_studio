/**
 * Creates a valid 16-bit mono PCM RIFF WAV buffer of the requested duration.
 * Used by the deterministic mock TTS provider so downstream audio tools see real WAV headers.
 * @param {{ durationMs: number, sampleRate?: number }} options
 */
export function createPcmWavBuffer({ durationMs, sampleRate = 16_000 }) {
  const clampedMs = Math.max(250, Math.round(durationMs));
  const channels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const sampleCount = Math.max(1, Math.round((clampedMs / 1_000) * sampleRate));
  const dataSize = sampleCount * channels * bytesPerSample;
  const headerSize = 44;
  const buffer = Buffer.alloc(headerSize + dataSize);

  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16); // PCM fmt chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
  buffer.writeUInt16LE(channels * bytesPerSample, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataSize, 40);
  return buffer;
}

/**
 * Reads sample rate and exact duration in milliseconds from a RIFF/WAVE PCM header.
 * @param {Buffer} buffer
 */
export function parseWavInfo(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.byteLength < 44) {
    throw new Error("WAV buffer is too short to contain a RIFF header.");
  }
  if (buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Audio buffer is not a valid RIFF WAVE file.");
  }

  let offset = 12;
  let sampleRate = 0;
  let byteRate = 0;
  let dataSize = 0;

  while (offset + 8 <= buffer.byteLength) {
    const chunkId = buffer.toString("ascii", offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    if (chunkId === "fmt " && chunkStart + 16 <= buffer.byteLength) {
      sampleRate = buffer.readUInt32LE(chunkStart + 4);
      byteRate = buffer.readUInt32LE(chunkStart + 8);
    } else if (chunkId === "data") {
      dataSize = Math.min(chunkSize, Math.max(0, buffer.byteLength - chunkStart));
      break;
    }
    offset = chunkStart + chunkSize + (chunkSize % 2);
  }

  if (!sampleRate || !byteRate) {
    throw new Error("WAV header is missing fmt chunk metadata.");
  }
  const durationMs = Math.max(1, Math.round((dataSize / byteRate) * 1_000));
  return { sampleRate, byteRate, dataSize, durationMs };
}
