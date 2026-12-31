import React, { useState } from "react";
import { movie, assetInfo } from "./network-rules.js";
import { pickerMedia } from "./image-actions.js";

const batch = 12;
export default function ImageBank({
  c,
  embedded,
  Media,
  attached,
  select,
  busy,
  photosOnly = false,
}) {
  const [shape, filter] = useState("all"),
    [limit, more] = useState(batch);
  const items = pickerMedia(c, embedded).filter(
    (s) => !photosOnly || !movie(s),
  );
  const matches = items.filter((src) => {
    if (shape === "all") return true;
    if (movie(src)) return shape === "video";
    if (shape === "photos") return true;
    const m = assetInfo(c, src);
    if (!m?.width || !m?.height) return false;
    return (
      shape ===
      (m.width === m.height ? "square" : m.width > m.height ? "wide" : "tall")
    );
  });
  return (
    <section className="imageBank" tabIndex={-1} aria-label="Client image bank">
      <div className="between">
        <strong>
          {c.name} · Image bank ({items.length})
        </strong>
        {items.length > 0 && (
          <select
            aria-label="Filter saved media"
            value={shape}
            onChange={(e) => {
              filter(e.target.value);
              more(batch);
            }}
          >
            <option value="all">All saved media</option>
            {!photosOnly && <option value="photos">Photos</option>}
            <option value="wide">Landscape</option>
            <option value="tall">Portrait</option>
            <option value="square">Square</option>
            {!photosOnly && <option value="video">Videos</option>}
          </select>
        )}
      </div>
      {!items.length ? (
        <small>No saved images yet. Upload a photo to add it here.</small>
      ) : !matches.length ? (
        <small>No matches with known dimensions. Try All saved media.</small>
      ) : (
        <>
          <small>Open an image to inspect it, then choose Use image.</small>
          <div className="bankGrid">
            {matches.slice(0, limit).map((src, i) => (
              <BankItem
                key={src}
                {...{ src, i, Media, select, busy }}
                used={attached.includes(src)}
                info={assetInfo(c, src)}
              />
            ))}
          </div>
          {limit < matches.length && (
            <button
              className="btn"
              type="button"
              onClick={() => more((n) => n + batch)}
            >
              Show more ({matches.length - limit})
            </button>
          )}
        </>
      )}
    </section>
  );
}
function BankItem({ src, i, Media, select, busy, used, info }) {
  const [failed, fail] = useState(false);
  const video = movie(src);
  return (
    <div className="bankItem">
      <Media
        src={src}
        controls
        enlarge
        alt={(video ? "Video " : "Saved image ") + (i + 1)}
        onUnavailable={() => fail(true)}
      />
      {info?.width > 0 && (
        <small>
          {info.width} × {info.height}
        </small>
      )}
      <button
        type="button"
        className="btn"
        disabled={busy || used || failed}
        aria-label={"Choose library item " + (i + 1)}
        onClick={() => select(src)}
      >
        {failed
          ? "Unavailable"
          : used
            ? "Attached"
            : video
              ? "Use video"
              : "Use image"}
      </button>
    </div>
  );
}
