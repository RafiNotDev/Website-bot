import { mkdtemp, rm } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable, Transform } from "node:stream";

const MAX_AUDIO_BYTES = 100 * 1024 * 1024;

export async function downloadAudioSource(url) {
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error("URL audio dari REST API tidak valid."); }
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    throw new Error("Protokol URL audio tidak didukung.");
  }

  const response = await fetch(parsed, {
    signal: AbortSignal.timeout(60_000),
    headers: { accept: "audio/*,application/octet-stream;q=0.9,*/*;q=0.5" }
  });
  if (!response.ok || !response.body) {
    throw new Error(`Gagal mengunduh audio (HTTP ${response.status}).`);
  }

  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > MAX_AUDIO_BYTES) throw new Error("Ukuran audio melebihi batas 100 MB.");

  const directory = await mkdtemp(join(tmpdir(), "rafibot-groupmusic-"));
  const filePath = join(directory, "track-audio.mp3");
  let received = 0;
  const limiter = new Transform({
    transform(chunk, _encoding, callback) {
      received += chunk.length;
      if (received > MAX_AUDIO_BYTES) return callback(new Error("Audio melebihi batas 100 MB."));
      callback(null, chunk);
    }
  });

  try {
    await pipeline(Readable.fromWeb(response.body), limiter, createWriteStream(filePath, { flags: "wx" }));
    if (received < 1024) throw new Error("File audio dari REST API kosong atau terlalu kecil.");
    return {
      filePath,
      cleanup: () => rm(directory, { recursive: true, force: true })
    };
  } catch (error) {
    await rm(directory, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}
