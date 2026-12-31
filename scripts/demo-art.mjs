// Draws the practice bakery's pictures. They are original artwork for this
// project, so the demo needs no stock photos. Run: node scripts/demo-art.mjs
import { mkdirSync } from "node:fs";
import sharp from "sharp";

const W = 800,
  H = 640,
  table = 440;
const ink = "#4a2618";
const at = (x, y, s, body, r = 0) =>
  '<g transform="translate(' +
  x +
  " " +
  y +
  ") rotate(" +
  r +
  ") scale(" +
  s +
  ')">' +
  body +
  "</g>";
const shadow = (w) =>
  '<ellipse cx="0" cy="4" rx="' +
  w +
  '" ry="' +
  w * 0.13 +
  '" fill="#2b120a" opacity=".16"/>';
const path = (d, fill, extra = "") =>
  '<path d="' + d + '" fill="' + fill + '" ' + extra + "/>";
const dot = (x, y, r, fill, extra = "") =>
  '<circle cx="' +
  x +
  '" cy="' +
  y +
  '" r="' +
  r +
  '" fill="' +
  fill +
  '" ' +
  extra +
  "/>";
const box = (x, y, w, h, r, fill, extra = "") =>
  '<rect x="' +
  x +
  '" y="' +
  y +
  '" width="' +
  w +
  '" height="' +
  h +
  '" rx="' +
  r +
  '" fill="' +
  fill +
  '" ' +
  extra +
  "/>";
const line = (d, stroke, w, extra = "") =>
  '<path d="' +
  d +
  '" fill="none" stroke="' +
  stroke +
  '" stroke-width="' +
  w +
  '" stroke-linecap="round" stroke-linejoin="round" ' +
  extra +
  "/>";
const oval = (x, y, rx, ry, fill, extra = "") =>
  '<ellipse cx="' +
  x +
  '" cy="' +
  y +
  '" rx="' +
  rx +
  '" ry="' +
  ry +
  '" fill="' +
  fill +
  '" ' +
  extra +
  "/>";

// Every object stands on y = 0 and is centered on x = 0.
const plate = (w = 150, fill = "#fffaf1") =>
  shadow(w * 1.02) +
  oval(0, -6, w, w * 0.15, fill) +
  oval(0, -9, w * 0.74, w * 0.095, "#eadfce");
const board = (w = 200) =>
  shadow(w) +
  box(-w, -20, w * 2, 22, 11, "#b9794a") +
  box(-w, -20, w * 2, 9, 5, "#cf9463");
const stand = (w = 150) =>
  shadow(70) +
  path("M-16-78h32l10 66h-52z", "#f1e4d2") +
  oval(0, -8, 62, 10, "#fffaf1") +
  oval(0, -80, w, 17, "#fffaf1") +
  oval(0, -84, w * 0.86, 10, "#eadfce");
const steam = (y) =>
  [-20, 2, 24]
    .map((x, i) =>
      line(
        "M" + x + " " + y + "c-14-18 14-28 0-48s8-24 2-36",
        "#fff",
        6,
        'opacity="' + (0.5 - i * 0.08) + '"',
      ),
    )
    .join("");
const croissant = () =>
  path(
    "M-120-14c-2-62 48-112 120-112s122 50 120 112c-1 16-26 18-34 2-16-34-48-48-86-48s-70 14-86 48c-8 16-33 14-34-2z",
    "#d98d3c",
  ) +
  path(
    "M-46-116c14-6 30-10 46-10s32 4 46 10l16 60c-18-9-40-12-62-12s-44 3-62 12z",
    "#eaa651",
  ) +
  path(
    "M-92-86c8-10 20-20 34-27l-12 62c-10 5-17 12-22 20-10-14-10-38 0-55zM92-86c-8-10-20-20-34-27l12 62c10 5 17 12 22 20 10-14 10-38 0-55z",
    "#e39a45",
  ) +
  line("M-46-116-62-56M46-116 62-56M-92-86-88-32M92-86 88-32", "#b0682a", 5) +
  line("M-26-106c16-6 36-6 52 0", "#f8cd87", 7);
const loaf = (a = "#c77a35", b = "#e6a55a") =>
  path(
    "M-130-30c-10-60 40-104 130-104S140-90 130-30C126-6 100 0 0 0s-126-6-130-30z",
    a,
  ) +
  path(
    "M-112-44c0-46 44-74 112-74s112 28 112 74c-30 14-70 18-112 18s-82-4-112-18z",
    b,
  ) +
  line("M-66-98-40-50M-12-110 10-54M42-106 60-54", "#fbe3b8", 13) +
  line("M-66-98-40-50M-12-110 10-54M42-106 60-54", a, 3, 'opacity=".5"');
const cutLoaf = () =>
  loaf() +
  at(
    150,
    0,
    1,
    path(
      "M-60 0c-14-34-14-96 20-112 30-14 66-8 76 22 10 32 4 66-4 90z",
      "#c77a35",
    ) +
      path(
        "M-50-8c-10-30-9-80 16-92 24-11 52-6 60 18 8 26 3 54-3 74z",
        "#f9e3b9",
      ) +
      [
        [-22, -70, 6],
        [4, -44, 5],
        [-14, -28, 4],
        [16, -74, 4],
        [-34, -46, 4],
        [18, -22, 4],
      ]
        .map(([x, y, r]) => dot(x, y, r, "#e9c78d"))
        .join(""),
  );
const slice = () =>
  path(
    "M-52 0c-8-40-14-78-2-98 14-22 94-22 108 0 12 20 6 58-2 98z",
    "#c98243",
  ) +
  path("M-42-8c-6-32-12-64-2-80 12-16 76-16 88 0 10 16 4 48-2 80z", "#f7dca8");
const cup = (drink = "#8a5230", mug = "#fffaf1") =>
  oval(0, -4, 96, 13, "#efe3d2") +
  line("M66-78c44-10 48 48-6 46", mug, 15) +
  path("M-70-92H70c2 48-14 88-38 90h-64c-24-2-40-42-38-90z", mug) +
  oval(0, -92, 70, 17, "#f0e4d3") +
  oval(0, -91, 60, 12, drink) +
  path(
    "M0-84c-24-8-22-18-10-16 6 1 8 4 10 6 2-2 4-5 10-6 12-2 14 8-10 16z",
    "#fdf0d8",
    'opacity=".9"',
  );
const wrapper = (fill) =>
  path("M-46-56H46L34 0h-68z", fill) +
  line(
    "M-28-54-21-2M-9-54-7-2M9-54 7-2M28-54 21-2",
    "#fff",
    4,
    'opacity=".45"',
  );
const cupcake = (frost, light, paper, top = "") =>
  wrapper(paper) +
  path(
    "M-56-54c-12-24 6-38 20-38-4-20 14-30 26-28C-8-136 0-142 6-146c2 10 6 16 8 26 16 0 26 12 22 28 18 0 30 20 20 38z",
    frost,
  ) +
  line(
    "M-38-70c22 10 56 8 76-4M-22-98c14 8 34 6 46-2",
    light,
    8,
    'opacity=".75"',
  ) +
  top;
const cherry =
  dot(4, -150, 13, "#c8313f") +
  dot(0, -154, 4, "#f59a9a") +
  line("M6-162c4-14 12-20 20-22", "#5f7f3b", 4);
const sprinkles = [
  [-30, -72, 30],
  [-6, -88, -20],
  [20, -76, 60],
  [34, -64, 0],
  [-16, -110, 45],
  [12, -108, -45],
  [-42, -60, 10],
]
  .map(([x, y, r], i) =>
    at(
      x,
      y,
      1,
      box(
        -7,
        -2.5,
        14,
        5,
        2.5,
        ["#ff5b6e", "#ffd15c", "#53a6a0", "#8d6bd1"][i % 4],
      ),
      r,
    ),
  )
  .join("");
const cookie = () =>
  dot(0, -62, 64, "#c98645") +
  dot(-3, -65, 57, "#dda05c") +
  [
    [-28, -86, 10],
    [10, -94, 8],
    [30, -62, 11],
    [-6, -58, 9],
    [-34, -48, 8],
    [12, -32, 9],
    [38, -88, 6],
  ]
    .map(
      ([x, y, r]) =>
        dot(x, y, r, "#54301f") + dot(x - 2, y - 3, r * 0.35, "#8b5a3c"),
    )
    .join("");
const macaron = (c, d) =>
  path("M-54-52c0-32 24-46 54-46s54 14 54 46z", c) +
  box(-56, -54, 112, 9, 4, d) +
  box(-50, -46, 100, 15, 7, "#fff4e2") +
  box(-56, -33, 112, 9, 4, d) +
  path("M-54-25H54C54-6 36 0 0 0s-54-6-54-25z", c) +
  line("M-34-74c8-10 18-13 28-14", "#fff", 6, 'opacity=".55"');
const doughnut = (c, extra = "") =>
  path(
    "M-92-34c0-34 42-50 92-50s92 16 92 50S50 0 0 0s-92 0-92-34z",
    "#d99a55",
  ) +
  path(
    "M-92-40c0-32 42-48 92-48s92 16 92 48c0 14-14 6-24 16-10 8-20-8-34 0-12 10-24-4-36 2-14 8-24-6-36 0-14 6-20-8-32-2-12 4-22-6-22-16z",
    c,
  ) +
  oval(0, -58, 26, 8, "#8d5228") +
  extra;
const dSprinkles = [
  [-58, -58, 20],
  [-34, -72, -40],
  [44, -70, 30],
  [64, -54, 80],
  [-10, -40, 10],
  [30, -42, -25],
  [0, -78, 5],
]
  .map(([x, y, r], i) =>
    at(
      x,
      y,
      1,
      box(-8, -3, 16, 6, 3, ["#fff", "#ffd15c", "#58b0a8"][i % 3]),
      r,
    ),
  )
  .join("");
const cake = (rows, w = 110, h = 52, drip = "", top = "") => {
  let y = 0,
    s = "";
  for (const [c, cream] of rows) {
    s +=
      box(-w, y - h, w * 2, h, 7, c) +
      box(-w - 3, y - h - 6, w * 2 + 6, 14, 7, cream);
    y -= h + 5;
  }
  return (
    s +
    (drip
      ? path(
          "M" +
            -w +
            " " +
            (y - 8) +
            "h" +
            w * 2 +
            "v26c-8 14-20 10-22-4-4 30-26 34-32 4-8 16-22 14-26-2-6 40-30 42-36 2-8 14-22 12-26-4-6 26-26 26-32-2-6 14-22 12-26-6z",
          drip,
        ) + oval(0, y - 6, w, 12, drip)
      : "") +
    at(0, y - 6, 1, top)
  );
};
const berry = (x, y, c = "#c8313f", r = 13) =>
  dot(x, y, r, c) +
  dot(x - r * 0.3, y - r * 0.3, r * 0.28, "#fff", 'opacity=".6"');
const candles = [-50, 0, 50]
  .map(
    (x, i) =>
      box(x - 5, -54, 10, 54, 3, ["#ff7a6b", "#ffd15c", "#58b0a8"][i]) +
      path("M" + x + "-84c12 14 9 26 0 26s-12-12 0-26z", "#ffb02e"),
  )
  .join("");
const pie = (fill = "#b23343") =>
  path("M-112-44H112L90 0H-90z", "#c98243") +
  oval(0, -46, 118, 26, "#d99a55") +
  oval(0, -48, 98, 19, fill) +
  line(
    "M-78-58 -20-32M-44-64 26-30M-4-66 66-36M42-64 88-46M78-58 20-32M44-64-26-30M4-66-66-36M-42-64-88-46",
    "#efbb74",
    9,
  ) +
  line("M-114-46c6-10 14-10 20 0", "#efbb74", 6);
const pieSlice = () =>
  path("M-110-26 96-66v56L-110 0z", "#b23343") +
  path("M-116-30 96-76c18-2 26 12 16 26L-110-18z", "#e3a55c") +
  path("M96-72c20-4 34 10 28 34L112-4 96-8z", "#c98243") +
  path("M-110-6 104-12v12h-214z", "#d99a55") +
  line("M-50-40-20-28M0-52l34 14M46-60l30 12", "#f6cf92", 7);
const tart = (fruit) =>
  path("M-66-34H66L52 0h-104z", "#c98243") +
  oval(0, -36, 70, 17, "#e0a35d") +
  oval(0, -40, 58, 13, "#fbe7b0") +
  fruit;
const swirl = () =>
  path(
    "M-88-40c0-32 38-48 88-48s88 16 88 48S52 0 0 0s-88-8-88-40z",
    "#cf8a45",
  ) +
  line(
    "M6-46c-12 6-22-4-12-12 16-10 40 0 36 16-6 18-50 22-66 4-14-22 14-42 44-40 36 2 60 20 52 42",
    "#7d441f",
    8,
  ) +
  line("M-66-58c14 22 32 6 42 18s24-6 34 6 28-10 48-6", "#fffaf1", 10);
const basket = () =>
  path("M-150-86H150L120 0H-120z", "#b9794a") +
  [0, 1, 2]
    .map((r) =>
      line(
        "M" + (-142 + r * 9) + " " + (-66 + r * 24) + "H" + (142 - r * 9),
        "#8d5530",
        5,
        'stroke-dasharray="20 14"',
      ),
    )
    .join("") +
  box(-158, -96, 316, 18, 9, "#cf9463");
const pin = () =>
  box(-120, -50, 240, 46, 20, "#dda66d") +
  box(-120, -50, 240, 16, 8, "#efc08a") +
  box(-168, -37, 54, 20, 10, "#b9794a") +
  box(114, -37, 54, 20, 10, "#b9794a");
const dough = () =>
  path("M-116 0c-22-46 30-94 104-92 72 0 140 38 124 92z", "#f7e2ba") +
  path(
    "M-86-46c24-28 66-32 96-28",
    "none",
    'stroke="#fff6df" stroke-width="10" stroke-linecap="round"',
  );
const jar = (c) =>
  box(-34, -96, 68, 96, 12, "#fff", 'opacity=".55"') +
  box(-30, -66, 60, 62, 10, c) +
  box(-30, -108, 60, 16, 5, "#b9794a");
const flowers = () =>
  [
    [-24, -124, "#ff8f7a"],
    [22, -132, "#ffd15c"],
    [0, -156, "#fff4e2"],
    [44, -104, "#ff8f7a"],
    [-44, -98, "#fff4e2"],
  ]
    .map(
      ([x, y, c]) =>
        line("M" + x + " " + y + "Q" + x / 3 + "-80 0-60", "#5f7f3b", 4) +
        [0, 72, 144, 216, 288]
          .map((a) =>
            dot(
              x + 10 * Math.cos((a * Math.PI) / 180),
              y + 10 * Math.sin((a * Math.PI) / 180),
              8,
              c,
            ),
          )
          .join("") +
        dot(x, y, 6, "#d98d3c"),
    )
    .join("") + path("M-24-66h48l8 56c0 14-64 14-64 0z", "#58908a");
const pastryShelf = (y, items) =>
  box(130, y, 540, 14, 4, "#8d5530") +
  items.map((it, i) => at(210 + i * 128, y, 0.5, it)).join("");
const shop = () =>
  box(110, 150, 580, 340, 10, "#f3d9b4") +
  box(150, 260, 230, 170, 8, "#ffe9a8") +
  box(440, 250, 120, 240, 8, "#7a3f24") +
  box(456, 268, 88, 120, 6, "#ffe9a8") +
  dot(544, 408, 6, "#ffd15c") +
  box(588, 260, 70, 110, 8, "#ffe9a8") +
  [0, 1, 2, 3, 4, 5, 6, 7]
    .map((i) =>
      path(
        "M" + (94 + i * 76.5) + " 176h76.5v46c0 34-76.5 34-76.5 0z",
        i % 2 ? "#fffaf1" : "#d9543f",
      ),
    )
    .join("") +
  box(94, 160, 612, 20, 8, "#7a3f24") +
  box(270, 92, 260, 56, 12, "#7a3f24") +
  '<text x="400" y="130" text-anchor="middle" font-family="Georgia,serif" font-size="32" font-weight="700" fill="#ffe9c9">SUNNY SIDE</text>' +
  at(214, 426, 0.55, loaf()) +
  at(320, 426, 0.55, croissant()) +
  at(690, 492, 1, flowers()) +
  at(80, 492, 1, flowers());

// [backdrop, table, objects]
const scenes = {
  1: [
    "#ffd98a",
    "#f2b04f",
    board(250) +
      at(-118, -20, 1, croissant()) +
      at(122, -20, 1.02, croissant()) +
      at(4, -72, 1.12, croissant()),
    400,
    560,
  ],
  2: [
    "#f0c9a0",
    "#b9794a",
    board(240) + at(-40, -20, 1.45, loaf()) + at(236, 0, 1, jar("#f4e3bd")),
  ],
  3: [
    "#ffcfa3",
    "#e58f55",
    plate(260) +
      at(-140, -14, 1.05, cookie()) +
      at(140, -14, 1.05, cookie()) +
      at(0, -14, 1.2, cookie()) +
      at(-68, -124, 0.95, cookie()) +
      at(74, -126, 0.95, cookie()),
  ],
  4: ["#a9d8dd", "#d7b98d", "SHOP"],
  6: [
    "#ffd0d8",
    "#f08c9c",
    stand(230) +
      at(-140, -86, 0.95, cupcake("#ff9fb2", "#ffd9e0", "#d9546e", sprinkles)) +
      at(140, -86, 0.95, cupcake("#ff9fb2", "#ffd9e0", "#d9546e", sprinkles)) +
      at(
        0,
        -86,
        1.15,
        cupcake("#ff86a0", "#ffd0da", "#b93a58", sprinkles + cherry),
      ),
  ],
  7: ["#dfe6c9", "#9db07a", board(280) + at(-70, -20, 1.2, cutLoaf())],
  8: [
    "#e9d6c2",
    "#c99a6b",
    dough()
      ? at(-150, 0, 1, dough()) +
        at(110, 0, 1.1, pin()) +
        at(150, -52, 0.8, croissant()) +
        at(-20, 40, 0.75, croissant())
      : "",
  ],
  9: [
    "#f7c9a8",
    "#c26e42",
    plate(230) + at(-40, -14, 1.5, swirl()) + at(262, 10, 1, cup()),
  ],
  11: [
    "#cfe3df",
    "#6f9f98",
    at(-130, 0, 1.35, cup() + steam(-112)) +
      at(140, 10, 1.35, cup("#6b3d25", "#ffb59f") + steam(-112)),
  ],
  13: [
    "#fff0cf",
    "#e7c37c",
    stand(230) +
      at(-135, -86, 1, cupcake("#fff6e3", "#f1dcb4", "#d9a24a")) +
      at(135, -86, 1, cupcake("#fff6e3", "#f1dcb4", "#d9a24a")) +
      at(0, -86, 1.15, cupcake("#fff6e3", "#f1dcb4", "#c98243", cherry)),
  ],
  16: [
    "#e3c3ad",
    "#8a5136",
    plate(240) +
      at(
        0,
        -14,
        1.25,
        cake(
          [
            ["#5a2f1f", "#7d4a30"],
            ["#5a2f1f", "#7d4a30"],
            ["#5a2f1f", "#8b5638"],
          ],
          104,
          48,
          "#3d1d12",
          [-60, -20, 20, 60]
            .map((x) => dot(x, -10, 17, "#7d4a30") + dot(x, -22, 9, "#8b5638"))
            .join(""),
        ),
      ),
  ],
  17: [
    "#f5dcae",
    "#9c5f38",
    at(-190, 0, 1.15, loaf()) +
      at(80, 0, 1, basket()) +
      at(20, -84, 0.8, loaf("#a85f29", "#cf8a45")) +
      at(150, -84, 0.8, loaf()) +
      at(300, 6, 1, flowers()),
  ],
  18: [
    "#d9c4e6",
    "#8d6aa8",
    stand(190) +
      at(
        0,
        -86,
        1.15,
        cake(
          [
            ["#f4d9a8", "#fff6e3"],
            ["#f4d9a8", "#fff6e3"],
            ["#f4d9a8", "#fff6e3"],
          ],
          112,
          46,
          "#4b2417",
          [-70, -35, 0, 35, 70].map((x) => berry(x, -10)).join(""),
        ),
      ),
  ],
  19: [
    "#f8c6bd",
    "#c4533f",
    board(290) +
      at(-140, -20, 1.12, pie()) +
      at(142, -20, 1.12, pie("#5b3a78")),
  ],
  20: [
    "#ffe2a6",
    "#e59b4c",
    plate(240) +
      [0, 1, 2, 3]
        .map((i) =>
          at(
            i % 2 ? 10 : -10,
            -14 - i * 40,
            1,
            path("M-120 0c-8-22-4-40 6-42h228c12 4 14 24 6 42z", "#c98243") +
              path("M-108-6c-6-14-3-26 4-28h208c8 2 10 16 4 28z", "#efbd74"),
          ),
        )
        .join("") +
      at(
        0,
        -172,
        1,
        path("M-60-6c10-22 40-28 60-26s52 6 60 26z", "#fffaf1") +
          berry(-34, -22) +
          berry(0, -36, "#3f4f9c") +
          berry(32, -22) +
          berry(8, -18, "#3f4f9c") +
          path("M8-48c12-18 30-16 34-10-8 12-20 16-34 10z", "#5f9b4b"),
      ),
  ],
  21: [
    "#c9e6f2",
    "#5fa3bd",
    plate(210) +
      at(0, -14, 1.2, doughnut("#ff9fb2", dSprinkles)) +
      at(8, -92, 1.2, doughnut("#6b3d25", dSprinkles)) +
      at(-6, -170, 1.2, doughnut("#fff6e3", dSprinkles)) +
      at(6, -248, 1.2, doughnut("#ffd15c", dSprinkles)),
  ],
  22: [
    "#fff1c2",
    "#eebf4d",
    board(300) +
      at(
        -180,
        -20,
        1.2,
        tart(berry(-30, -52) + berry(0, -60) + berry(30, -52) + berry(0, -44)),
      ) +
      at(
        0,
        -20,
        1.2,
        tart(
          berry(-28, -52, "#3f4f9c") +
            berry(0, -60, "#3f4f9c") +
            berry(28, -52, "#3f4f9c") +
            berry(0, -44, "#c8313f"),
        ),
      ) +
      at(
        180,
        -20,
        1.2,
        tart(
          dot(0, -52, 26, "#7fb24a") +
            dot(0, -52, 17, "#b7dc83") +
            dot(0, -52, 6, "#fffbe4") +
            berry(-40, -46) +
            berry(40, -46),
        ),
      ),
  ],
  26: [
    "#dcebc7",
    "#86a862",
    at(-60, 0, 1.75, cup("#9cbf5d")) +
      at(200, 6, 0.95, plate(110) + at(0, -10, 0.8, croissant())),
  ],
  27: ["#f2e0c4", "#a3643b", "CASE"],
  29: [
    "#cde4e8",
    "#e2b36d",
    plate(240) + at(0, -14, 1.6, pieSlice()) + at(250, 8, 0.85, cup()),
  ],
  31: [
    "#e7dcf7",
    "#a891d6",
    plate(270) +
      at(-150, -14, 1.1, macaron("#ff9fb2", "#e9708a")) +
      at(0, -14, 1.1, macaron("#a8d8a0", "#78b56f")) +
      at(150, -14, 1.1, macaron("#ffd77a", "#e8b246")) +
      at(-76, -120, 1.1, macaron("#b9a4ee", "#8d74cf")) +
      at(76, -120, 1.1, macaron("#8fd0de", "#58a6b8")) +
      at(0, -226, 1.1, macaron("#ffb48a", "#e8875a")),
  ],
  32: [
    "#ffd3b8",
    "#f0795f",
    stand(200) +
      at(
        0,
        -86,
        1.05,
        cake(
          [
            ["#ff9fb2", "#fff6e3"],
            ["#8fd0de", "#fff6e3"],
            ["#ffd77a", "#fff6e3"],
          ],
          118,
          48,
          "",
          candles,
        ),
      ),
  ],
  33: [
    "#f7dfae",
    "#c9863f",
    at(-70, -84, 0.95, loaf()) +
      at(80, -88, 0.95, loaf("#a85f29", "#cf8a45")) +
      at(0, -130, 0.95, loaf("#b96d2e", "#dd9850")) +
      [-30, 26]
        .map((x, i) =>
          at(
            x,
            -110,
            1,
            box(-16, -170, 32, 190, 16, "#d9994f") +
              line("M-8-140 8-124M-8-104 8-88M-8-68 8-52", "#fbe3b8", 7),
            i ? 18 : -14,
          ),
        )
        .join("") +
      at(0, 6, 1.35, basket()),
  ],
  35: [
    "#ead9c8",
    "#b98a63",
    at(-90, 0, 1.25, dough()) +
      at(180, 10, 0.95, pin()) +
      at(-300, 0, 1.1, jar("#fff6e3")) +
      [
        [-10, 60],
        [60, 84],
        [-150, 76],
        [210, 74],
        [130, 60],
      ]
        .map(([x, y]) => oval(x, y, 30, 6, "#fff", 'opacity=".5"'))
        .join(""),
  ],
  38: [
    "#f6cbd0",
    "#a85467",
    at(
      -120,
      0,
      1,
      plate(150) +
        at(
          0,
          -14,
          1,
          path("M-100 0V-96L96-126V0z", "#f4d9a8") +
            path("M-100-44 96-60v14L-100-30z", "#d9546e") +
            path("M-104-98 96-132c12 0 14 10 8 20l-204 28z", "#fff6e3") +
            berry(20, -134, "#c8313f", 17),
        ),
    ) + at(170, 6, 1.25, cup() + steam(-112)),
  ],
};
mkdirSync("client/public/bakery", { recursive: true });
for (const [id, [back, front, art]] of Object.entries(scenes)) {
  const light =
    dot(640, 120, 92, "#fff", 'opacity=".28"') +
    dot(640, 120, 58, "#fff", 'opacity=".4"');
  const room =
    box(0, 0, W, H, 0, back) +
    light +
    path("M0 " + table + "h800v200H0z", front) +
    box(0, table, W, 10, 0, "#fff", 'opacity=".22"');
  const body =
    art === "SHOP"
      ? box(0, 0, W, H, 0, back) +
        light +
        box(0, 486, W, 154, 0, front) +
        shop()
      : art === "CASE"
        ? box(0, 0, W, H, 0, back) +
          box(100, 70, 600, 500, 18, "#7a3f24") +
          box(122, 92, 556, 430, 8, "#fff0cf") +
          pastryShelf(236, [croissant(), swirl(), croissant(), swirl()]) +
          pastryShelf(372, [
            cupcake("#ff9fb2", "#ffd9e0", "#d9546e", sprinkles),
            cupcake("#fff6e3", "#f1dcb4", "#d9a24a", cherry),
            cupcake("#7d4a30", "#a06a49", "#5a2f1f", sprinkles),
            cupcake("#a8d8a0", "#d9f0d4", "#5f9b4b", cherry),
          ]) +
          pastryShelf(508, [
            pie(),
            loaf(),
            pie("#5b3a78"),
            doughnut("#ff9fb2", dSprinkles),
          ]) +
          path("M150 92h70L130 522h-8V210z", "#fff", 'opacity=".2"')
        : room + at(W / 2, 540, 1.12, art);
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 640" width="800" height="640">' +
    body +
    "</svg>";
  await sharp(Buffer.from(svg))
    .webp({ quality: 84 })
    .toFile("client/public/bakery/" + id + ".webp");
}
console.log(Object.keys(scenes).length + " pictures in client/public/bakery");
