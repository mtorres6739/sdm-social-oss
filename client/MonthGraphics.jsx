import React, { useState, useEffect, useRef, useMemo } from "react";
import { ArrowLeft, Check, ImagePlus, Images, Pencil, X } from "lucide-react";
import { asset, portable } from "./portable.js";
import { studioPhotos, sizes, layouts } from "./creative.js";
import {
  batchLimit,
  draftMonth,
  batchMetadata,
  batchReceipt,
  planGraphics,
} from "./graphic-batch.js";
import { GraphicProof, batchFile } from "./GraphicProof.jsx";
import { localNow } from "./planning.js";

const dateLabel = (when) =>
  new Date(when.slice(0, 10) + "T12:00").toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

function Card({ client, row, index, sources, edit, remove, locked, report }) {
  const [expanded, show] = useState(false);
  const { design: d, target, url } = row;
  const post = client.posts.find((p) => p.id === target.id);
  return (
    <article className="gbCard">
      <div className="gbLine">
        <strong>
          {index + 1} · {dateLabel(post.when)}
        </strong>
        {url ? (
          <small className="gbDone">
            <Check size={14} /> Saved
          </small>
        ) : (
          <button
            className="text"
            disabled={locked}
            onClick={() => show(!expanded)}
          >
            <Pencil size={14} />
            {expanded ? "Done" : "Edit"}
          </button>
        )}
        <button
          className="icon"
          aria-label={"Exclude graphic " + (index + 1)}
          disabled={locked}
          onClick={remove}
        >
          <X size={15} />
        </button>
      </div>
      <GraphicProof c={client} design={d} onStatus={report} />
      <div className="gbCaption" title={post.caption}>
        {post.caption}
      </div>
      <small>
        {layouts[d.layout]} ·{" "}
        {post.media.length
          ? "Append after " + post.media.length + " existing"
          : "No attachments"}
      </small>
      {expanded && !url && (
        <fieldset disabled={locked} className="gbFields">
          <label>
            Headline
            <textarea
              rows="2"
              value={d.headline}
              onChange={(e) => edit({ headline: e.target.value })}
            />
          </label>
          <label>
            Supporting text
            <input
              value={d.detail}
              onChange={(e) => edit({ detail: e.target.value })}
            />
          </label>
          <label>
            Call to action
            <input
              value={d.cta}
              onChange={(e) => edit({ cta: e.target.value })}
            />
          </label>
          <label>
            Brand name
            <input
              value={d.byline}
              onChange={(e) => edit({ byline: e.target.value })}
            />
          </label>
          <label>
            Layout
            <select
              value={d.layout}
              onChange={(e) => edit({ layout: e.target.value })}
            >
              {Object.entries(layouts).map(([k, v]) => (
                <option key={k} value={k} disabled={!d.photo && k !== "type"}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {sources.length > 0 && (
            <details>
              <summary>Choose photo</summary>
              <div className="csPhotos">
                {sources.map((src, n) => (
                  <button
                    key={n}
                    aria-label={"Photo " + (n + 1)}
                    aria-pressed={d.photo === src && d.layout !== "type"}
                    onClick={() =>
                      edit({
                        photo: src,
                        layout: d.layout === "type" ? "poster" : d.layout,
                      })
                    }
                  >
                    <img src={asset(src)} alt="" loading="lazy" />
                  </button>
                ))}
              </div>
            </details>
          )}
          {d.layout !== "type" && (
            <label>
              Crop position
              <input
                type="range"
                min="0"
                max="100"
                value={d.position}
                onChange={(e) => edit({ position: Number(e.target.value) })}
              />
            </label>
          )}
          <button
            className="btn"
            aria-pressed={d.reverse}
            onClick={() => edit({ reverse: !d.reverse })}
          >
            Swap colors
          </button>
        </fieldset>
      )}
    </article>
  );
}

export default function MonthGraphics({
  c,
  Modal,
  close,
  save,
  busy,
  upload,
  refreshStudio,
  initialMonth,
}) {
  // Freeze original draft/kit revisions for the entire review. Library writes
  // refresh app state but must not silently retarget the approved proof.
  const [client] = useState(c);
  const [month, setMonth] = useState(() => {
    if (initialMonth) return initialMonth;
    const now = localNow(c).toFormat("yyyy-MM");
    const options = [
      ...new Set(
        c.posts
          .filter((p) => p.status === "Draft" && !p.remote && p.when)
          .map((p) => p.when.slice(0, 7)),
      ),
    ].sort();
    return (
      options.find((value) => value >= now && draftMonth(c, value).length) ||
      now
    );
  });
  const [size, setSize] = useState("square");
  const [picked, pick] = useState([]);
  const [rows, setRows] = useState([]);
  const [phase, setPhase] = useState("select");
  const [running, run] = useState(false);
  const [error, fail] = useState("");
  const [progress, setProgress] = useState(0);
  const stop = useRef(false),
    active = useRef(true);
  const sources = useMemo(
    () =>
      studioPhotos(client, Boolean(portable || client.localDemo)).filter(
        (src) => src !== client.creativeKit?.logo,
      ),
    [client],
  );
  const drafts = useMemo(() => draftMonth(client, month), [client, month]);
  const selected = drafts.filter((p) => picked.includes(p.id));
  const saved = rows.filter((r) => r.url).length;
  const missing = rows.filter((r) => !r.url && r.issue !== "").length;
  const locked = busy || running;
  const allSaved = rows.length > 0 && saved === rows.length;
  const review = phase === "review";
  const pending = rows.length > 0;
  useEffect(() => {
    active.current = true;
    const guard = (e) => {
      if (pending || running) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => {
      active.current = false;
      window.removeEventListener("beforeunload", guard);
    };
  }, [pending, running]);
  function leave(next) {
    if (locked) return;
    if (
      pending &&
      !window.confirm(
        saved
          ? "Leave this batch? Saved graphics stay in the library. The attachment list and any unsaved edits will be cleared."
          : "Discard unsaved designs? Your drafts will stay unchanged.",
      )
    )
      return;
    next();
  }
  function patchRow(id, patch) {
    setRows((prev) =>
      prev.map((r) => (r.target.id === id ? { ...r, ...patch } : r)),
    );
  }
  function preview() {
    setRows(planGraphics(client, selected, month, sources, size));
    setPhase("review");
    fail("");
  }
  async function produce() {
    if (locked || missing || allSaved) return;
    run(true);
    stop.current = false;
    fail("");
    setProgress(0);
    let number = 0;
    try {
      const fresh = await refreshStudio();
      for (const [i, row] of rows.entries()) {
        number = i + 1;
        batchReceipt(fresh, batchMetadata(client, row));
      }
      for (const [i, row] of rows.entries()) {
        if (row.url) continue;
        if (!active.current || stop.current) break;
        number = i + 1;
        setProgress(number);
        const image = await batchFile(client, row.design);
        if (!active.current || stop.current) break;
        const url = await upload(image, batchMetadata(client, row));
        if (!active.current) return;
        patchRow(row.target.id, { url });
      }
    } catch (e) {
      if (active.current)
        fail((number ? "Graphic " + number + ": " : "") + e.message);
    } finally {
      if (active.current) run(false);
    }
  }
  function remove(row) {
    if (
      (row.edited || row.url) &&
      !window.confirm(
        row.url
          ? "Exclude this graphic from attachment? Its image will stay in the library."
          : "Discard edits to this graphic and exclude it?",
      )
    )
      return;
    const next = rows.filter((r) => r.target.id !== row.target.id);
    setRows(next);
    pick((ids) => ids.filter((id) => id !== row.target.id));
    fail("");
    if (!next.length) setPhase("select");
  }
  const label = rows.length === 1 ? "1 draft" : rows.length + " drafts";
  const back = () =>
    leave(() => {
      setPhase("select");
      setRows([]);
      fail("");
    });
  return (
    <Modal title="Month graphics" close={() => leave(close)} wide>
      <div className="gb">
        <div className="gbLine">
          <strong>{client.name}</strong>
          <small>Local render · 0 credits</small>
        </div>
        {phase === "select" ? (
          <>
            <div className="gbPlan">
              <label>
                Client month
                <input
                  type="month"
                  value={month}
                  onChange={(e) => {
                    setMonth(e.target.value);
                    pick([]);
                  }}
                />
              </label>
              <label>
                Graphic size
                <select value={size} onChange={(e) => setSize(e.target.value)}>
                  {Object.entries(sizes).map(([k, s]) => (
                    <option value={k} key={k}>
                      {s.name} · {s.ratio}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p>
              Choose up to {batchLimit} dated, local drafts with space for an
              image. The studio uses attached photos first, then rotates client
              uploads or creates type designs.
            </p>
            {drafts.length ? (
              <>
                <div className="gbLine">
                  <strong>{drafts.length} eligible</strong>
                  <button
                    className="text"
                    onClick={() =>
                      pick(
                        drafts
                          .filter((p) => !p.media.length)
                          .slice(0, batchLimit)
                          .map((p) => p.id),
                      )
                    }
                  >
                    Without media
                  </button>
                  <button
                    className="text"
                    onClick={() =>
                      pick(
                        picked.length
                          ? []
                          : drafts.slice(0, batchLimit).map((p) => p.id),
                      )
                    }
                  >
                    {picked.length
                      ? "Clear"
                      : drafts.length > batchLimit
                        ? "Select first 31"
                        : "Select all"}
                  </button>
                </div>
                <div className="gbDrafts">
                  {drafts.map((p) => (
                    <label key={p.id}>
                      <input
                        type="checkbox"
                        checked={picked.includes(p.id)}
                        disabled={
                          picked.length >= batchLimit && !picked.includes(p.id)
                        }
                        onChange={(e) =>
                          pick(
                            e.target.checked
                              ? [...picked, p.id]
                              : picked.filter((id) => id !== p.id),
                          )
                        }
                      />
                      <span>
                        <small>
                          {dateLabel(p.when)} · {p.when.slice(11, 16)} ·{" "}
                          {p.media.length
                            ? p.media.length + " attached"
                            : "No media"}
                        </small>
                        <span>{p.caption}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </>
            ) : (
              <div className="notice">
                No eligible drafts this month. Try another month or save dated
                drafts with Plan month first.
              </div>
            )}
            <div className="gbFoot">
              <small>
                {picked.length} of {batchLimit} selected
              </small>
              <button
                className="btn primary"
                disabled={!picked.length}
                onClick={preview}
              >
                <Images />
                Preview graphics
              </button>
            </div>
          </>
        ) : review ? (
          <>
            <div className="gbLine">
              <button className="text" disabled={locked} onClick={back}>
                <ArrowLeft size={15} />
                Drafts
              </button>
              <strong>
                {sizes[size].name} · {month}
              </strong>
            </div>
            <p>
              Review one graphic per draft. Saving to the library does not
              change posts. You can attach saved graphics in a separate step.
            </p>
            <div className="gbGrid">
              {rows.map((row, i) => (
                <Card
                  key={row.target.id}
                  client={client}
                  row={row}
                  index={i}
                  sources={sources}
                  locked={locked}
                  report={(issue) => patchRow(row.target.id, { issue })}
                  edit={(fields) => {
                    patchRow(row.target.id, {
                      edited: true,
                      design: { ...row.design, ...fields },
                      issue: null,
                    });
                    fail("");
                  }}
                  remove={() => remove(row)}
                />
              ))}
            </div>
            <div className="gbFoot">
              {error && (
                <div role="alert" className="notice" style={{ width: "100%" }}>
                  {error}
                </div>
              )}
              <small role="status">
                {running
                  ? "Saving " + (progress || 1) + " of " + rows.length + "…"
                  : saved +
                    " of " +
                    rows.length +
                    " saved" +
                    (missing ? " · " + missing + " not ready" : "")}
              </small>
              {running ? (
                <button className="btn" onClick={() => (stop.current = true)}>
                  Stop after current
                </button>
              ) : allSaved ? (
                <>
                  <button className="btn" onClick={() => leave(close)}>
                    Library only
                  </button>
                  <button
                    className="btn primary"
                    onClick={() => {
                      fail("");
                      setPhase("confirm");
                    }}
                  >
                    Review attachments
                  </button>
                </>
              ) : (
                <button
                  className="btn primary"
                  disabled={locked || !!missing}
                  onClick={produce}
                >
                  <ImagePlus />
                  {saved ? "Save remaining" : "Save to library"}
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <h3>Attach to {label}?</h3>
            <p>
              Append one saved graphic to each draft below. Existing
              attachments, captions, destinations and times stay in place. No
              review request, scheduling or publishing.
            </p>
            <div className="gbDrafts">
              {rows.map(({ target, design, url }) => (
                <div key={target.id} className="gbSummary">
                  <img src={asset(url)} alt="" />
                  <span>
                    <small>
                      {dateLabel(
                        client.posts.find((p) => p.id === target.id).when,
                      )}
                    </small>
                    {design.headline}
                  </span>
                </div>
              ))}
            </div>
            <div className="gbFoot">
              <button
                className="btn"
                disabled={locked}
                onClick={() => setPhase("review")}
              >
                Back
              </button>
              <button
                className="btn primary"
                disabled={locked}
                onClick={() =>
                  save(
                    "attach-graphics",
                    {
                      month,
                      rows: rows.map(({ target, url }) => ({
                        id: target.id,
                        url,
                      })),
                    },
                    "Graphics attached to " + label + ". Posts remain drafts.",
                  )
                }
              >
                Attach to {label}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
