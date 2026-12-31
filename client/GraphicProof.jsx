import React, { useEffect, useRef, useState } from "react";
import { asset, portable } from "./portable.js";
import { defaultKit, graphicIssue, studioPhotos, sizes } from "./creative.js";
import { paintGraphic, jpegFile } from "./graphic-render.js";
import "./graphic-batch.css";

import { readGraphicImage, readyFonts } from "./graphic-load.js";
export function loadPhoto(src, signal) {
  return readGraphicImage(src ? asset(src) : null, signal);
}

async function render(c, design, file, signal) {
  const kit = c.creativeKit || defaultKit;
  const issue = graphicIssue(c, design);
  if (issue) throw Error(issue);
  const sources = studioPhotos(c, Boolean(portable || c.localDemo));
  const source = design.layout === "type" ? "" : design.photo;
  if (kit.logo && !sources.includes(kit.logo))
    throw Error("Choose an available logo in Brand profile.");
  if (source && source !== file && !sources.includes(source))
    throw Error("Choose an uploaded photo.");
  const [image, logo] = await Promise.all([
    loadPhoto(source, signal),
    loadPhoto(kit.logo, signal),
    readyFonts(document.fonts?.ready, signal),
  ]);
  const canvas = document.createElement("canvas");
  paintGraphic(canvas, design, kit, image, logo);
  return canvas;
}
export async function batchFile(c, design) {
  const canvas = await render(c, design);
  try {
    return await jpegFile(canvas, design.size);
  } finally {
    canvas.width = 0;
  }
}

// Render serially so a full month doesn't decode 31 source photos at once.
// Retain only small canvases for comparing, never full-resolution outputs.
let queue = Promise.resolve();
export function GraphicProof({ c, design, file, onStatus }) {
  const ref = useRef(null);
  const callback = useRef(onStatus);
  callback.current = onStatus;
  const [error, setError] = useState(null);
  useEffect(() => {
    const cancel = new AbortController();
    let active = true;
    setError(null);
    callback.current?.(null);
    queue = queue.then(async () => {
      if (!active) return;
      let canvas;
      try {
        canvas = await render(c, design, file, cancel.signal);
        if (!active) return;
        const dest = ref.current;
        dest.width = 440;
        dest.height = Math.round((canvas.height * 440) / canvas.width);
        dest.getContext("2d").drawImage(canvas, 0, 0, dest.width, dest.height);
        setError("");
        callback.current?.("");
      } catch (e) {
        if (active) {
          setError(e.message);
          callback.current?.(e.message);
        }
      } finally {
        if (canvas) canvas.width = 0;
      }
    });
    return () => {
      active = false;
      cancel.abort();
    };
  }, [c, design, file]);
  return (
    <span className="gbProof">
      <canvas
        ref={ref}
        aria-label={design.headline + " preview"}
        width={440}
        height={Math.round((440 * sizes[design.size].height) / 1080)}
        style={{ visibility: error !== "" ? "hidden" : "visible" }}
      />
      {error !== "" && <span role="status">{error || "Preparing…"}</span>}
    </span>
  );
}
