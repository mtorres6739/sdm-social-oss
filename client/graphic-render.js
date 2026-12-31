import { sizes, typefaces } from "./creative.js";

const white = "#ffffff";
const black = "#101114";
export function ink(hex) {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)
    .map((pair) => {
      const s = parseInt(pair, 16) / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? black : white;
}

// Never ellipsize the deliverable. Try a smaller font, then ask for shorter copy.
export function fitLines(
  ctx,
  value,
  width,
  max,
  min,
  lines,
  family,
  weight = 700,
) {
  if (!value.trim()) return null;
  for (let size = max; size >= min; size -= 2) {
    const font = weight + " " + size + "px " + family;
    ctx.font = font;
    const rows = [];
    for (const line of value.trim().split(/\n/)) {
      let row = "";
      for (const word of line.trim().split(/\s+/)) {
        const joined = row ? row + " " + word : word;
        if (row && ctx.measureText(joined).width > width) {
          rows.push(row);
          row = word;
        } else row = joined;
      }
      rows.push(row);
    }
    // Balance an orphaned final word unless the operator set explicit line breaks.
    if (rows.length > 1 && !value.trim().includes("\n")) {
      const last = rows.length - 1;
      let prev = rows[last - 1].split(" ");
      while (prev.length > 1) {
        const longer = prev.at(-1) + " " + rows[last];
        const shorter = prev.slice(0, -1).join(" ");
        if (
          ctx.measureText(longer).width > width ||
          ctx.measureText(longer).width > ctx.measureText(rows[last - 1]).width
        )
          break;
        rows[last] = longer;
        rows[last - 1] = shorter;
        prev.pop();
      }
    }
    if (
      rows.length <= lines &&
      rows.every((row) => ctx.measureText(row).width <= width)
    )
      return { font, rows, size, height: Math.ceil(size * 1.12) * rows.length };
  }
  throw Error(
    "Text doesn’t fit this layout. Shorten the copy or choose another size.",
  );
}

function cover(ctx, photo, w, h, position) {
  const scale = Math.max(w / photo.width, h / photo.height);
  // Floating-point division can overshoot a source edge by a fraction of a pixel.
  const sw = Math.min(photo.width, w / scale),
    sh = Math.min(photo.height, h / scale);
  ctx.drawImage(
    photo,
    ((photo.width - sw) * position) / 100,
    ((photo.height - sh) * position) / 100,
    sw,
    sh,
    0,
    0,
    w,
    h,
  );
}
function text(ctx, box, x, y, color) {
  if (!box) return y;
  ctx.fillStyle = color;
  ctx.font = box.font;
  for (const line of box.rows) {
    ctx.fillText(line, x, y + box.size * 0.89);
    y += Math.ceil(box.size * 1.12);
  }
  return y;
}
function rect(ctx, color, x, y, w, h, r = 0) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}
function ring(ctx, x, y, r, thickness, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = thickness;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
}

export function paintGraphic(canvas, design, kit, photo, logo) {
  const { headline, detail, cta, byline, layout, size, position, reverse } =
    design;
  const { height: h } = sizes[size],
    w = 1080;
  const primary = reverse ? kit.accent : kit.primary;
  const accent = reverse ? kit.primary : kit.accent;
  const family = typefaces[kit.font],
    sans = typefaces.sans;
  const split = layout === "split",
    poster = layout === "poster",
    story = size === "story";
  const x = 70,
    safe = story ? 215 : 68,
    width = w - 2 * x;
  const photoHeight = split ? Math.round(h * (story ? 0.52 : 0.46)) : h;
  const color = poster ? white : ink(primary);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { alpha: false });
  ctx.textBaseline = "alphabetic";
  rect(ctx, primary, 0, 0, w, h);
  if (split || poster) {
    if (!photo) throw Error("Choose a photo for this layout.");
    cover(ctx, photo, w, photoHeight, position);
    const shade = ctx.createLinearGradient(0, 0, 0, photoHeight);
    shade.addColorStop(0, "#000000a6");
    shade.addColorStop(0.38, "#00000000");
    if (poster) {
      shade.addColorStop(0.74, "#000000ae");
      shade.addColorStop(1, "#000000ee");
    }
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, photoHeight);
    if (split) rect(ctx, accent, 0, photoHeight, w, 14);
  } else {
    ctx.save();
    ctx.globalAlpha = 0.68;
    for (let i = 0; i < 7; i++)
      ring(ctx, w + 35, h * 0.135, 200 + i * 42, 16, accent);
    ctx.restore();
    rect(ctx, primary, 0, safe - 10, 720, 105);
  }
  // Logos sit on a white backing, matching the upload pipeline's JPEG background.
  const brandX = logo ? x + 178 : x;
  if (logo) {
    const k = Math.min(132 / logo.width, 66 / logo.height);
    rect(ctx, white, x, safe - 10, 154, 88, 12);
    ctx.drawImage(
      logo,
      x + (154 - logo.width * k) / 2,
      safe + 34 - (logo.height * k) / 2,
      logo.width * k,
      logo.height * k,
    );
  }
  const brand = fitLines(
    ctx,
    byline,
    layout === "type" ? 690 - brandX : w - x - brandX,
    36,
    22,
    2,
    sans,
    700,
  );
  text(
    ctx,
    brand,
    brandX,
    safe + 35 - (brand?.height || 0) / 2,
    layout === "type" ? color : white,
  );
  const maxCopy = split ? h - photoHeight - safe - 56 : h - 2 * safe - 175;
  const sub = fitLines(ctx, detail, width, 40, 28, 3, sans, 500);
  const action = fitLines(ctx, cta, width - 80, 34, 22, 1, sans);
  const extra = (action ? 111 : 0) + (sub ? sub.height + 23 : 0);
  let head;
  const maxSize = split ? 88 : poster ? 114 : 144;
  for (let max = maxSize; max >= 38; max -= 4) {
    head = fitLines(ctx, headline, width, max, 38, split ? 4 : 5, family);
    if (head.height + extra <= maxCopy) break;
  }
  if (head.height + extra > maxCopy)
    throw Error("Shorten the supporting text or choose a taller format.");
  const free = Math.max(0, maxCopy - extra - head.height);
  const offset = split ? free / 2 : poster ? 0 : free * 0.38;
  const top = h - safe - extra - head.height - offset;
  if (poster) {
    const shade = ctx.createLinearGradient(0, top - 160, 0, top + head.height);
    shade.addColorStop(0, "#00000000");
    shade.addColorStop(0.32, "#00000080");
    shade.addColorStop(1, "#00000030");
    ctx.fillStyle = shade;
    ctx.fillRect(0, top - 160, w, h);
    rect(ctx, accent, x, top - 38, 108, 10);
  } else if (!split) {
    // Clear the motif behind longer headlines to keep text legible.
    rect(ctx, primary, 0, top - 55, w, h);
    rect(ctx, accent, x, top - 40, 123, 11);
  }
  const end = text(ctx, head, x, top, color);
  text(ctx, sub, x, end + 23, color);
  if (action) {
    ctx.font = action.font;
    const length = Math.ceil(ctx.measureText(action.rows[0]).width) + 76;
    rect(ctx, accent, x, h - safe - 78 - offset, length, 78, 39);
    text(
      ctx,
      action,
      x + 38,
      h - safe - 39 - offset - action.height / 2,
      ink(accent),
    );
  }
}

// Render all requested sizes before the first write. A deliberate retry uses
// the same design's receipts, never a URL from an abandoned editor or old kit.
export async function saveGraphicSizes({
  selected,
  receipts,
  current,
  render,
  upload,
  onSaved,
}) {
  const pending = [];
  for (const key of selected) {
    if (!current()) return;
    if (!receipts[key]) pending.push([key, await render(key)]);
  }
  for (const [key, image] of pending) {
    if (!current()) return;
    const url = await upload(image);
    if (!current()) return;
    receipts[key] = url;
    onSaved({ ...receipts });
  }
}

export function jpegFile(canvas, size) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob || blob.type !== "image/jpeg" || blob.size >= 4000000) {
          reject(Error("Couldn’t export under 4 MB. Try a smaller format."));
          return;
        }
        resolve(
          new File([blob], "graphic-" + size + ".jpg", { type: blob.type }),
        );
      },
      "image/jpeg",
      0.92,
    );
  });
}
