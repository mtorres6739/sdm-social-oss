import { defaultKit, sizes, typefaces } from "./creative.js";
import { ink, fitLines } from "./graphic-render.js";

// Chrome Prompt API, on-device inference only. The model authors a scene,
// never markup, executable drawing commands, text to publish or URLs.
const shapes = [
  "disc",
  "oval",
  "ring",
  "arch",
  "peak",
  "hill",
  "wave",
  "star",
  "pine",
];
const percent = { type: "integer", minimum: 0, maximum: 100 };
const fields = {
  shape: { type: "string", enum: shapes },
  color: { type: "string" },
  x: percent,
  y: percent,
  width: percent,
  height: percent,
};
const schema = {
  type: "object",
  properties: {
    sky: { type: "string" },
    layers: {
      type: "array",
      minItems: 4,
      maxItems: 18,
      items: {
        type: "object",
        properties: fields,
        required: Object.keys(fields),
      },
    },
  },
  required: ["sky", "layers"],
};
export function readScene(raw) {
  if (typeof raw !== "string" || raw.length > 12000) return null;
  const color = (s) => typeof s === "string" && /^#[a-f0-9]{6}$/i.test(s);
  let scene;
  try {
    scene = JSON.parse(raw);
  } catch {
    return null;
  }
  if (
    !color(scene?.sky) ||
    !Array.isArray(scene.layers) ||
    scene.layers.length < 4 ||
    scene.layers.length > 18
  )
    return null;
  for (const l of scene.layers) {
    if (
      !shapes.includes(l?.shape) ||
      !color(l.color) ||
      ![l.x, l.y, l.width, l.height].every(
        (n) => Number.isInteger(n) && n >= 0 && n <= 100,
      ) ||
      !l.width ||
      !l.height
    )
      return null;
  }
  return scene;
}
export async function drawWithAI(model, brief, kit, signal, progress) {
  if (!brief.trim() || brief.length > 600)
    throw Error("Describe an illustration in up to 600 characters.");
  const session = await model.create({
    signal,
    monitor(m) {
      m.addEventListener("downloadprogress", (e) =>
        progress(Math.round(e.loaded * 100)),
      );
    },
  });
  try {
    signal.throwIfAborted();
    const raw = await session.prompt(
      "Design an original flat, layered editorial illustration in a wide landscape frame. " +
        "Return a hex sky color and 6 to 12 layered shapes, back to front. All colors are six-digit #RRGGBB. " +
        "x and y are the CENTER in percentages from top left. Width and height are percentages of frame. " +
        "Use bold overlapping forms, strong contrast, one clear focal point and a cohesive palette inspired by " +
        kit.primary +
        " and " +
        kit.accent +
        ". Use an abstract visual metaphor if needed. No words. Art direction: " +
        brief,
      { signal, responseConstraint: schema },
    );
    signal.throwIfAborted();
    const scene = readScene(raw);
    if (!scene)
      throw Error(
        "The model didn’t return a usable illustration. Try a simpler brief.",
      );
    return scene;
  } finally {
    session.destroy();
  }
}

function shape(ctx, l, w, h) {
  ctx.save();
  ctx.translate((w * l.x) / 100, (h * l.y) / 100);
  const a = (w * l.width) / 200,
    b = (h * l.height) / 200;
  ctx.scale(a, l.shape === "disc" ? a : b);
  ctx.fillStyle = l.color;
  ctx.beginPath();
  switch (l.shape) {
    case "ring":
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.moveTo(0.68, 0);
      ctx.arc(0, 0, 0.68, 0, Math.PI * 2);
      break;
    case "disc":
    case "oval":
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      break;
    case "hill":
      ctx.ellipse(0, 1, 1, 2, 0, Math.PI, Math.PI * 2);
      break;
    case "arch":
      ctx.arc(0, 0, 1, Math.PI, Math.PI * 2);
      ctx.lineTo(1, 1);
      ctx.lineTo(-1, 1);
      break;
    case "wave":
      ctx.moveTo(-1, 0);
      ctx.bezierCurveTo(-0.5, -2, 0.65, 1.15, 1, -0.6);
      ctx.lineTo(1, 1);
      ctx.lineTo(-1, 1);
      break;
    case "peak":
      ctx.moveTo(-1, 1);
      ctx.lineTo(0, -1);
      ctx.lineTo(1, 1);
      break;
    case "star":
      for (let i = 0; i < 16; i++) {
        const r = i % 2 ? 0.36 : 1;
        ctx.lineTo(
          Math.cos((i * Math.PI) / 8) * r,
          Math.sin((i * Math.PI) / 8) * r,
        );
      }
      break;
    case "pine":
      for (let i = 0; i < 3; i++) {
        const r = 0.55 + 0.22 * i,
          y = -1 + 0.46 * i;
        ctx.moveTo(0, y);
        ctx.lineTo(r, y + 0.99);
        ctx.lineTo(-r, y + 0.99);
        ctx.closePath();
      }
      break;
  }
  ctx.fill(l.shape === "ring" ? "evenodd" : "nonzero");
  ctx.restore();
}

export function paintScene(canvas, scene, copy, size, kit = defaultKit) {
  const w = (canvas.width = 1080),
    h = (canvas.height = sizes[size].height);
  const ctx = canvas.getContext("2d");
  const cut = Math.round(h * 0.57);
  ctx.fillStyle = scene.sky;
  ctx.fillRect(0, 0, w, h);
  for (const l of scene.layers) shape(ctx, l, w, cut);
  ctx.fillStyle = kit.primary;
  ctx.fillRect(0, cut, w, h - cut);
  ctx.fillStyle = kit.accent;
  ctx.fillRect(74, cut + 51, 88, 8);
  ctx.fillStyle = ink(kit.primary);
  const family = typefaces[kit.font],
    title = fitLines(
      ctx,
      copy.headline,
      932,
      Math.min(101, Math.round(h / 13)),
      40,
      3,
      family,
    );
  const byline = fitLines(ctx, copy.byline, 932, 32, 18, 1, family, 500);
  if (title.height > h - cut - 164)
    throw Error("Shorten the headline or choose a taller format.");
  ctx.textBaseline = "top";
  ctx.font = title.font;
  title.rows.forEach((line, i) =>
    ctx.fillText(line, 74, cut + 88 + i * Math.ceil(title.size * 1.12)),
  );
  if (byline) {
    ctx.font = byline.font;
    ctx.fillText(byline.rows[0], 74, h - 76);
  }
}
