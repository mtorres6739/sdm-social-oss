import { formats } from "./platform-copy.js";
import { assetInfo, localAsset, movie, ruleFor } from "./network-rules.js";
import { pickerMedia } from "./image-actions.js";

export function sourcePhotos(c, source, platform, embedded) {
  const rule = ruleFor(platform);
  const photos = source.media || [];
  const bank = new Set(pickerMedia(c, embedded));
  const media = photos
    .filter((s) => bank.has(s) && !movie(s))
    .slice(0, rule.photos);
  const note = !photos.length
    ? ""
    : !rule.photos
      ? "Video required. Photos weren’t copied."
      : media.length < photos.length
        ? "Using " +
          media.length +
          " of " +
          photos.length +
          " attachments. Check the photo limit and choose from the client image bank for external or unsupported media."
        : "";
  return { media, note };
}
const sha = async (blob) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");

export async function readFitSource(
  c,
  src,
  { embedded, asset, token, metadata, signal, expected },
) {
  if (movie(src) || !pickerMedia(c, embedded).includes(src))
    throw Error("Choose a photo in this client’s image bank.");
  if (localAsset(src)) {
    if (embedded || c.library.filter((s) => s === src).length !== 1)
      throw Error("Choose a saved photo.");
    const info = assetInfo(c, src) || (await metadata(src));
    const r = await fetch(src, {
      headers: token ? { "x-client": token } : {},
      redirect: "error",
      mode: "same-origin",
      cache: "no-store",
      signal,
    });
    if (!r.ok)
      throw Object.assign(Error("Photo unavailable."), { status: r.status });
    const blob = await r.blob();
    if (
      info?.type !== "image" ||
      (expected && info.digest !== expected) ||
      blob.type !== "image/jpeg" ||
      blob.size !== info.bytes ||
      (await sha(blob)) !== info.digest
    )
      throw Error("The saved photo changed. Upload it again.");
    return blob;
  }
  const url = asset(src);
  if (!(
    (embedded && /^data:image\/(?:jpeg|png|webp);base64,/.test(url)) ||
    (c.demo && c.localDemo && url === src && src.startsWith("blob:")) ||
    (c.demo && src === url && /^\/bakery\/\d+\.webp$/.test(src))
  ))
    throw Error("Unsupported source.");
  const r = await fetch(url, { redirect: "error", signal });
  if (!r.ok) throw Error("Photo unavailable.");
  return r.blob();
}

// Fit, never stretch or crop away a face, a disclaimer, or text. Extend
// the background with a softened copy. Keep room for vertical video controls.
export function paintFit(canvas, bitmap, k) {
  const [w, h] = formats[k].size;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  const { width, height } = bitmap;
  const margin = k === "tiktok" ? 0.84 : width === w && height === h ? 0.94 : 1;
  const fill = Math.max(w / width, h / height) * 1.12;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  const draw = (scale) =>
    ctx.drawImage(
      bitmap,
      (w - width * scale) / 2,
      (h - height * scale) / 2,
      width * scale,
      height * scale,
    );
  ctx.save();
  ctx.filter = "blur(28px) brightness(72%)";
  draw(fill);
  ctx.restore();
  ctx.imageSmoothingQuality = "high";
  draw(Math.min(w / width, h / height) * margin);
}
export async function fitPhoto(c, src, k, options) {
  const rule = ruleFor(k);
  if (!rule?.photos) throw Error("This network needs video.");
  const blob = await readFitSource(c, src, options);
  const digest = localAsset(src) ? await sha(blob) : null;
  options.signal.throwIfAborted();
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  try {
    paintFit(canvas, bitmap, k);
    for (const quality of [0.92, 0.84, 0.74, 0.62]) {
      options.signal.throwIfAborted();
      const photo = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality),
      );
      if (
        !photo ||
        photo.type !== "image/jpeg" ||
        !photo.size ||
        photo.size > Math.min(3900000, rule.mb * 990000)
      )
        continue;
      const info = {
        width: canvas.width,
        height: canvas.height,
        type: "image",
        bytes: photo.size,
        digest: await sha(photo),
      };
      return {
        src,
        digest,
        info,
        file: new File(
          [photo],
          k + "-" + canvas.width + "x" + canvas.height + ".jpg",
          { type: photo.type },
        ),
      };
    }
    throw Error("Use a simpler image to fit this platform’s file limit.");
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 1;
  }
}
