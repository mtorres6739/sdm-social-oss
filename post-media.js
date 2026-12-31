import { createHash } from "node:crypto";
import { Worker, parentPort, workerData } from "node:worker_threads";
import { createFile } from "mp4box";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
export async function photoInfo(bytes) {
  const { default: sharp } = await import("sharp");
  const { width, height, format } = await sharp(bytes, {
    limitInputPixels: 40000000,
  }).metadata();
  if (format !== "jpeg" || !width || !height) throw Error("Invalid photo");
  return {
    width,
    height,
    bytes: bytes.length,
    type: "image",
    digest: digest(bytes),
  };
}
// Parse only on a dedicated, short-lived worker in the upload route. Limit
// parse time and concurrent work separately from the container's byte cap.
let active = 0;
export async function inspectClip(bytes) {
  if (bytes.length > 4_000_000)
    throw Object.assign(Error("Choose a video up to 4 MB."), { status: 400 });
  if (active >= 2)
    throw Object.assign(
      Error("Another video is being checked. Try again shortly."),
      { status: 429 },
    );
  active++;
  let worker, timer;
  try {
    worker = new Worker(new URL("./post-media.js", import.meta.url), {
      workerData: { inspectClip: Uint8Array.from(bytes) },
      resourceLimits: {
        maxOldGenerationSizeMb: 96,
        maxYoungGenerationSizeMb: 16,
      },
      execArgv: [],
    });
    return await new Promise((resolve, reject) => {
      const fail = () =>
        reject(
          Object.assign(
            Error(
              "Choose a complete, unfragmented H.264 MP4 with optional AAC audio, up to 4 MB.",
            ),
            { status: 400 },
          ),
        );
      timer = setTimeout(fail, 5000);
      worker.once("message", resolve);
      worker.once("error", fail);
      worker.once("exit", fail);
    });
  } finally {
    clearTimeout(timer);
    if (worker) await worker.terminate();
    active--;
  }
}
if (parentPort && workerData?.inspectClip instanceof Uint8Array) {
  parentPort.postMessage(videoInfo(Buffer.from(workerData.inspectClip)));
}
// Conservative MP4 metadata check, not a decoder or a provider acceptance test.
export function videoInfo(bytes) {
  const invalid = () =>
    Object.assign(
      Error(
        "Choose a complete, unfragmented H.264 MP4 with optional AAC audio, up to 4 MB.",
      ),
      { status: 400 },
    );
  try {
    if (bytes.length > 4000000 || bytes.toString("ascii", 4, 8) !== "ftyp")
      throw invalid();
    const file = createFile(true);
    let info;
    file.onReady = (value) => {
      info = value;
    };
    file.onError = () => {
      throw invalid();
    };
    const buffer = Uint8Array.from(bytes).buffer;
    buffer.fileStart = 0;
    file.appendBuffer(buffer);
    file.flush();
    if (
      !info ||
      info.isFragmented ||
      info.videoTracks.length !== 1 ||
      info.audioTracks.length > 1 ||
      info.tracks.length !== 1 + info.audioTracks.length ||
      info.audioTracks.some((a) => !/^mp4a\.40\./i.test(a.codec))
    )
      throw invalid();
    const track = info.videoTracks[0],
      { width, height } = track.video;
    const duration = track.duration / track.timescale;
    if (
      !/^avc1\./i.test(track.codec) ||
      !(
        width > 0 &&
        height > 0 &&
        width <= 4096 &&
        height <= 4096 &&
        duration > 0 &&
        duration <= 14400 &&
        track.nb_samples > 0
      )
    )
      throw invalid();
    const data = file.boxes.filter((box) => box.type === "mdat");
    if (
      data.length !== 1 ||
      file.boxes.some((b) => b.start + b.size > bytes.length)
    )
      throw invalid();
    const start = data[0].start + data[0].hdr_size,
      end = data[0].start + data[0].size;
    let total = 0;
    const spans = [];
    for (const t of info.tracks) {
      const samples = file.getTrackById(t.id).samples;
      if (!samples.length || samples.length > 200000) throw invalid();
      for (const s of samples) {
        total += s.size;
        spans.push([s.offset, s.offset + s.size]);
        if (
          !Number.isSafeInteger(s.offset) ||
          !Number.isSafeInteger(s.size) ||
          s.size <= 0 ||
          s.offset < start ||
          s.offset + s.size > end ||
          total > end - start
        )
          throw invalid();
      }
    }
    spans.sort((a, b) => a[0] - b[0]);
    if (spans.some(([start], i) => i > 0 && start < spans[i - 1][1]))
      throw invalid();
    const frames = file.getTrackById(track.id).samples;
    const hash = createHash("sha256");
    for (const s of frames)
      hash.update(bytes.subarray(s.offset, s.offset + s.size));
    return {
      type: "video",
      width,
      height,
      duration,
      codec: "H.264",
      fps: frames.length / duration,
      bytes: bytes.length,
      digest: hash.digest("hex"),
      fileDigest: digest(bytes),
    };
  } catch {
    throw invalid();
  }
}
