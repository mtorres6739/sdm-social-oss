import React, { useState, useEffect, useRef } from "react";
import { Sparkles } from "lucide-react";
import { defaultKit, graphicIssue, sizes } from "./creative.js";
import { jpegFile } from "./graphic-render.js";
import { drawWithAI, paintScene } from "./image-ai.js";

export default function ImageGenerator({
  c,
  p,
  Media,
  busy,
  work,
  uploadGraphic,
  attach,
}) {
  const kit = c.creativeKit || defaultKit;
  const [heading, title] = useState(
    () =>
      p.caption
        ?.trim()
        .split(/[.!?\n]/u)[0]
        ?.slice(0, 82) || "",
  );
  const [brief, describe] = useState(() =>
    heading ? "An editorial illustration inspired by " + heading : "",
  );
  const [size, format] = useState("square"),
    [availability, available] = useState("checking");
  const [running, run] = useState(""),
    [error, report] = useState(""),
    [scene, result] = useState(null);
  const [image, preview] = useState(null);
  const operation = useRef(null);
  const model = globalThis.LanguageModel;
  const copy = {
    headline: heading.trim(),
    byline: c.name,
    detail: "",
    cta: "",
    revision: kit.revision,
  };
  const issue = graphicIssue(c, copy);
  const locked = !!(busy || running);
  useEffect(() => {
    let active = true;
    async function check() {
      try {
        const status = await model?.availability();
        if (active)
          available(
            ["available", "downloadable", "downloading"].includes(status)
              ? status
              : "unavailable",
          );
      } catch {
        if (active) available("unavailable");
      }
    }
    check();
    return () => {
      active = false;
      operation.current?.abort();
      operation.current = null;
    };
  }, [model]);
  useEffect(() => {
    let active = true,
      url;
    preview(null);
    if (!scene || issue) return;
    (async () => {
      try {
        const canvas = document.createElement("canvas");
        paintScene(canvas, scene, copy, size, kit);
        const file = await jpegFile(canvas, size);
        if (active) {
          url = URL.createObjectURL(file);
          preview({ url, file, copy });
          report("");
        }
      } catch (e) {
        if (active) report(e.message);
      }
    })();
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [scene, size, heading, kit, c.name, issue]);
  async function generate() {
    if (locked || operation.current || issue || !brief.trim()) return;
    const controller = new AbortController();
    operation.current = controller;
    report("");
    run("Creating illustration…");
    result(null);
    try {
      const next = await drawWithAI(
        model,
        brief,
        kit,
        controller.signal,
        (n) => {
          if (!controller.signal.aborted)
            run(
              n === 100
                ? "Creating illustration…"
                : "Downloading model · " + n + "%",
            );
        },
      );
      if (!controller.signal.aborted) {
        result(next);
        available("available");
      }
    } catch (e) {
      if (!controller.signal.aborted)
        report(
          "Couldn’t create an illustration. Check your browser’s on-device model or simplify the brief.",
        );
    } finally {
      if (controller === operation.current) {
        operation.current = null;
        run("");
      }
    }
  }
  return (
    <section className="imageAI" aria-label="Generate an image with AI">
      <strong>AI illustration</strong>
      <small>
        Make a branded graphic with an on-device model, not a photograph. No
        paid credits. Your existing photo is not sent to the model.
      </small>
      <label>
        Art direction
        <textarea
          rows={3}
          maxLength={600}
          disabled={locked}
          value={brief}
          onChange={(e) => {
            describe(e.target.value);
            result(null);
            report("");
          }}
          placeholder="A pale sunrise behind layers of blue mountains"
        />
      </label>
      {availability === "unavailable" ? (
        <div className="notice">
          On-device AI isn’t available here. Use a supported desktop Chrome
          browser with Gemini Nano, or copy your brief and upload a finished
          image.
        </div>
      ) : (
        <>
          <label>
            Headline on the graphic
            <input
              maxLength={100}
              value={heading}
              disabled={locked}
              onChange={(e) => title(e.target.value)}
            />
          </label>
          <label>
            Format
            <select
              value={size}
              disabled={locked}
              onChange={(e) => format(e.target.value)}
            >
              {Object.entries(sizes).map(([key, v]) => (
                <option key={key} value={key}>
                  {v.name} · {v.ratio}
                </option>
              ))}
            </select>
          </label>
          {availability === "downloadable" && (
            <small>
              Your browser needs a large one-time model download. Use Wi-Fi and
              allow several GB of space.
            </small>
          )}
          {issue && <small>{issue}</small>}
          {error && <div role="alert">{error}</div>}
          {running ? (
            <div className="between">
              <span role="status">{running}</span>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  operation.current?.abort();
                  operation.current = null;
                  run("");
                }}
              >
                Stop
              </button>
            </div>
          ) : (
            <button
              className="btn"
              type="button"
              disabled={
                locked ||
                !!issue ||
                !brief.trim() ||
                availability === "checking"
              }
              onClick={generate}
            >
              <Sparkles />
              {availability === "checking"
                ? "Checking on-device AI…"
                : availability === "downloadable"
                  ? "Download model & generate"
                  : scene
                    ? "Generate another"
                    : "Generate illustration"}
            </button>
          )}
          {image && !issue && (
            <div className="picture">
              <Media src={image.url} enlarge alt="AI illustration preview" />
              <button
                className="btn primary"
                type="button"
                disabled={locked}
                onClick={() =>
                  work(async () => {
                    const src = await uploadGraphic(image.file, image.copy);
                    attach(src);
                  })
                }
              >
                Use image & save to library
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
