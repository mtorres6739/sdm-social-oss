import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  Download,
  ImagePlus,
  LockKeyhole,
  Palette,
  Plus,
  Type,
  PanelsTopLeft,
  Image as ImageIcon,
} from "lucide-react";
import { asset, portable } from "./portable.js";
import {
  creditPlan,
  defaultKit,
  graphicIssue,
  graphicMedia,
  initialDesign,
  layouts,
  sizes,
  studioPhotos,
  typefaces,
  validateGraphic,
  validColor,
  validCeiling,
} from "./creative.js";
import {
  ink,
  jpegFile,
  paintGraphic,
  saveGraphicSizes,
} from "./graphic-render.js";
import "./creative.css";
import { readyFonts } from "./graphic-load.js";
import { GraphicProof, loadPhoto } from "./GraphicProof.jsx";
import { designChoices } from "./graphic-batch.js";

function localSources(c) {
  return studioPhotos(c, Boolean(portable || c.localDemo));
}

function Photos({ sources, selected, onPick, busy }) {
  const [count, more] = useState(12);
  return (
    <div className="csPhotos">
      {sources.slice(0, count).map((src, i) => (
        <button
          key={i}
          disabled={busy}
          aria-pressed={src === selected}
          aria-label={"Photo " + (i + 1)}
          onClick={() => onPick(src)}
        >
          <img src={asset(src)} loading="lazy" alt="" />
        </button>
      ))}
      {count < sources.length && (
        <button
          className="btn"
          aria-label="More photos"
          disabled={busy}
          onClick={() => more(count + 12)}
        >
          <Plus size={16} />
        </button>
      )}
    </div>
  );
}

export function VisualKit({ c, kit = defaultKit, update, upload, busy }) {
  const set = (patch) => update("creativeKit", { ...kit, ...patch });
  const sources = localSources(c).filter((src) => c.library?.includes(src));
  const colors = ["primary", "accent"];
  const color = (key) => (validColor(kit[key]) ? kit[key] : defaultKit[key]);
  return (
    <section className="panel csIdentity">
      <h3>
        <Palette size={18} /> Brand kit
      </h3>
      <p>
        Used by Creative Studio for this client. Save the profile to apply
        changes.
      </p>
      <div className="csKitGrid">
        <div
          className="csSwatch"
          style={{
            backgroundColor: color("primary"),
            color: ink(color("primary")),
            "--cs-headline": typefaces[kit.font],
          }}
        >
          {kit.logo && sources.includes(kit.logo) ? (
            <img src={asset(kit.logo)} alt="Selected logo" />
          ) : (
            <span>Aa</span>
          )}
          <strong>{c.name}</strong>
          <span
            className="csSwatchAccent"
            style={{
              backgroundColor: color("accent"),
              color: ink(color("accent")),
            }}
          >
            Accent
          </span>
        </div>
        <div className="csKitForm">
          <div className="csColorRow">
            {colors.map((key) => (
              <div key={key}>
                <label htmlFor={"hex-" + key}>
                  {key === "primary" ? "Primary" : "Accent"}
                </label>
                <span>
                  <input
                    type="color"
                    aria-label={"Pick " + key + " color"}
                    value={color(key)}
                    disabled={busy}
                    onChange={(e) => set({ [key]: e.target.value })}
                  />
                  <input
                    id={"hex-" + key}
                    type="text"
                    spellCheck={false}
                    aria-invalid={!validColor(kit[key])}
                    disabled={busy}
                    value={kit[key]}
                    onChange={(e) =>
                      set({
                        [key]: e.target.value
                          .trim()
                          .replace(/^[a-f0-9]{6}$/i, "#$&"),
                      })
                    }
                  />
                </span>
              </div>
            ))}
          </div>
          {colors.some((key) => !validColor(kit[key])) && (
            <small role="status">
              Enter six hex digits for each color, like #183D38.
            </small>
          )}
          <label>
            Headline font
            <select
              value={kit.font}
              disabled={busy}
              onChange={(e) => set({ font: e.target.value })}
            >
              <option value="sans">Sans · Inter</option>
              <option value="serif">Serif · Georgia</option>
              <option value="mono">Mono · Courier</option>
            </select>
          </label>
        </div>
        <div className="csKitForm">
          <label>
            AI image limit per request (credits)
            <input
              type="number"
              min="0"
              max="1000000"
              step="1"
              disabled={busy}
              value={kit.limit}
              aria-invalid={!validCeiling(kit.limit)}
              onChange={(e) =>
                set({
                  limit: e.target.value === "" ? "" : Number(e.target.value),
                })
              }
            />
          </label>
          <small>
            {validCeiling(kit.limit)
              ? "0 blocks paid images. This ceiling is for estimates only. Setting it does not enable spending."
              : "Enter a whole number from 0 to 1,000,000 credits."}
          </small>
          <div className="csBtns">
            {upload((url) => set({ logo: url }))}
            {kit.logo && (
              <button
                className="text"
                onClick={() => set({ logo: "" })}
                disabled={busy}
              >
                Remove logo
              </button>
            )}
          </div>
          <small>
            Uploads are added to the client’s library immediately. Use a logo
            that works on white.
          </small>
        </div>
      </div>
      {!!sources.length && (
        <details>
          <summary>Choose a logo from uploads</summary>
          <Photos
            busy={busy}
            sources={sources}
            selected={kit.logo}
            onPick={(src) => set({ logo: src })}
          />
        </details>
      )}
    </section>
  );
}

function CreditPlanner({ c, design, kit, busy }) {
  const [unit, setUnit] = useState(""),
    [count, setCount] = useState(1);
  const plan = creditPlan(unit, count, kit.limit);
  return (
    <details className="csCredits">
      <summary>
        <LockKeyhole size={14} /> AI photo brief &amp; cost estimate
      </summary>
      <div className="csKitForm">
        <p>
          Paid generation is off. No prompt or photo is sent. This calculator
          uses your rate, not a verified provider quote.
        </p>
        <label>
          Background brief for {c.name}
          <textarea
            rows={3}
            readOnly
            onFocus={(e) => e.target.select()}
            value={
              "Create a " +
              sizes[design.size].ratio +
              " editorial photo for " +
              c.name +
              " about " +
              design.headline.replace(/[.!?]+$/, "") +
              ". Use " +
              kit.primary +
              " and " +
              kit.accent +
              " as color references. Keep the lower half simple for a headline. Do not include text, logos or watermarks."
            }
          />
        </label>
        <div className="csPair">
          <label>
            Credits per image
            <input
              type="number"
              step="0.01"
              disabled={busy}
              min="0.01"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="Enter rate"
            />
          </label>
          <label>
            Images
            <input
              type="number"
              step="1"
              disabled={busy}
              min="1"
              max="10"
              value={count}
              onChange={(e) =>
                setCount(e.target.value === "" ? "" : Number(e.target.value))
              }
            />
          </label>
        </div>
        <small role="status">
          {plan
            ? "Estimate: " +
              plan.estimate +
              " credits · " +
              (kit.limit === 0
                ? "Paid images blocked"
                : plan.within
                  ? "Within limit"
                  : "Over limit")
            : unit
              ? "Use a positive rate with up to two decimals and 1–10 images."
              : "Enter a rate to estimate."}{" "}
          Client limit: {kit.limit} credits per request.
        </small>
      </div>
    </details>
  );
}

function Choice({ c, design, file, label, selected, choose }) {
  const [ready, setReady] = useState(false);
  return (
    <button
      type="button"
      disabled={!ready}
      aria-pressed={selected}
      onClick={choose}
    >
      <GraphicProof
        c={c}
        design={design}
        file={file}
        onStatus={(error) => setReady(error === "")}
      />
      <span>
        {label}
        {selected && <Check size={15} />}
      </span>
    </button>
  );
}
const icons = { poster: ImageIcon, split: PanelsTopLeft, type: Type };
export function CreativeStudio({
  c,
  p,
  P,
  work,
  busy,
  notify,
  back,
  changed,
  onAttached,
  refreshStudio,
  upload,
}) {
  const kit = c.creativeKit || defaultKit;
  const sources = useMemo(() => localSources(c), [c]);
  const [design, setDesign] = useState(() => initialDesign(c, p, sources));
  const [file, setFile] = useState("");
  const [replace, setReplace] = useState(false);
  const [comparing, compare] = useState(false);
  const choices = useMemo(() => designChoices(design, kit), [design, kit]);
  const [error, setError] = useState(""),
    [ready, setReady] = useState(null);
  const [saved, setSaved] = useState({});
  const input = useRef(),
    canvas = useRef(),
    cache = useRef({}),
    rendering = useRef(false);
  const { size, layout, photo } = design;
  const source = layout === "type" ? "" : photo;
  const missingLogo = kit.logo && !sources.includes(kit.logo);
  const blocked =
    graphicIssue(c, design) ||
    (missingLogo ? "Choose an available logo in Brand profile." : "") ||
    (source && source !== file && !sources.includes(source)
      ? "Choose a photo from this client’s library."
      : "");
  const current = ready?.design === design && ready.kit === kit;
  const available = current && !blocked && !busy && !error;
  // Invalidate outstanding work when this editor closes, including on account changes.
  useEffect(
    () => () => {
      cache.current = {};
    },
    [],
  );
  const revision = useRef(kit.revision);
  useEffect(() => {
    if (revision.current === kit.revision) return;
    revision.current = kit.revision;
    cache.current = {};
    setSaved({});
    changed.current = true;
    notify("Brand kit updated. Check the new preview before saving.");
  }, [kit.revision]);
  function update(fields) {
    if (
      rendering.current ||
      Object.keys(fields).every((k) => fields[k] === design[k])
    )
      return;
    changed.current = true;
    cache.current = {};
    setSaved({});
    setDesign((prev) => ({ ...prev, ...fields }));
  }
  function pick(src) {
    if (src === source || rendering.current) return;
    setReplace(false);
    update({ photo: src, layout: layout === "type" ? "poster" : layout });
  }
  useEffect(
    () => () => {
      if (file) URL.revokeObjectURL(file);
    },
    [file],
  );
  function chooseFile(e) {
    if (rendering.current) return;
    const image = e.target.files[0];
    e.target.value = "";
    if (!image) return;
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(image.type) ||
      image.size > 12000000
    ) {
      notify("Choose a JPG, PNG or WebP up to 12 MB.");
      return;
    }
    const url = URL.createObjectURL(image);
    setFile(url);
    pick(url);
  }
  const images = useMemo(
    () =>
      Promise.all([loadPhoto(source), loadPhoto(missingLogo ? "" : kit.logo)]),
    [source, kit.logo, missingLogo],
  );
  useEffect(() => {
    let active = true;
    const cancel = new AbortController();
    setError("");
    setReady(null);
    const draw = async () => {
      try {
        const [image, logo] = await images;
        await readyFonts(document.fonts?.ready, cancel.signal);
        if (!active || blocked) return;
        paintGraphic(canvas.current, design, kit, image, logo);
        setReady({ design, kit, image, logo });
      } catch (e) {
        if (active) setError(e.message);
      }
    };
    draw();
    return () => {
      active = false;
      cancel.abort();
    };
  }, [images, design, kit, blocked]);
  function output(kind) {
    if (!available || rendering.current) return;
    work(async () => {
      rendering.current = true;
      const results = cache.current;
      const { headline, byline, detail, cta } = design;
      const metadata = {
        headline,
        byline,
        detail,
        cta,
        revision: kit.revision,
      };
      try {
        // A cached attachment or download can skip the media endpoint entirely.
        // Recheck policy for those actions too, even without a focus event.
        const latest = await refreshStudio();
        if (results !== cache.current) return;
        validateGraphic(latest, metadata);
        if (source && source !== file && !localSources(latest).includes(source))
          throw Error("Choose a photo from this client’s library.");
        if (kind === "download") {
          const image = await jpegFile(canvas.current, size);
          if (results !== cache.current) return;
          const a = document.createElement("a");
          a.href = URL.createObjectURL(image);
          a.download = image.name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 30000);
          return;
        }
        await saveGraphicSizes({
          selected: kind === "set" ? Object.keys(sizes) : [size],
          receipts: results,
          current: () => results === cache.current,
          render(key) {
            const target = document.createElement("canvas");
            paintGraphic(
              target,
              { ...design, size: key },
              kit,
              ready.image,
              ready.logo,
            );
            return jpegFile(target, key);
          },
          upload: (image) => upload(image, metadata),
          onSaved: setSaved,
        });
        if (results !== cache.current) return;
        if (kind === "attach") {
          const media = graphicMedia(
            p.media,
            results[size],
            replace ? source : null,
          );
          changed.current = false;
          P({ ...p, media });
          onAttached();
          back();
          notify("Graphic attached. Save your draft to keep the post changes.");
        } else {
          changed.current = false;
          notify("Three sizes in the media library. Post unchanged.");
        }
      } catch (e) {
        notify(e.message);
      } finally {
        rendering.current = false;
      }
    });
  }
  const used = Object.keys(saved).length;
  return (
    <div className="cs">
      <div className="csTop">
        <button
          className="text"
          onClick={comparing ? () => compare(false) : back}
          disabled={busy}
        >
          <ArrowLeft />
          {comparing ? "Back to design" : "Return to post"}
        </button>
        {!comparing && choices.length > 1 && (
          <button
            className="btn gbCompare"
            disabled={busy}
            onClick={() => compare(true)}
          >
            <PanelsTopLeft size={16} /> Compare designs
          </button>
        )}
        <span>Local render · 0 credits</span>
      </div>
      {comparing && (
        <div className="gbPick">
          <h3>Choose a design</h3>
          <small>
            {sizes[size].name} · Your copy and crop stay the same. Nothing is
            uploaded.
          </small>
          <div className="gbChoices">
            {choices.map((option, i) => (
              <Choice
                key={i}
                c={c}
                design={option}
                file={file}
                selected={
                  layout === option.layout && design.reverse === option.reverse
                }
                label={
                  design.photo
                    ? layouts[option.layout]
                    : i
                      ? "Swap colors"
                      : "Current colors"
                }
                choose={() => {
                  if (layout !== option.layout) setReplace(false);
                  update({ layout: option.layout, reverse: option.reverse });
                  compare(false);
                }}
              />
            ))}
          </div>
        </div>
      )}
      <div
        className="csWorkspace"
        style={comparing ? { display: "none" } : undefined}
      >
        <div className="csPreview">
          <div className="csPaper">
            <canvas
              ref={canvas}
              aria-label={"Graphic preview for " + c.name}
              style={{
                aspectRatio: "1080/" + sizes[size].height,
                visibility: current ? "visible" : "hidden",
              }}
            />
            {!current && (
              <div className="csWarning" role="status">
                {blocked || error || "Preparing preview…"}
              </div>
            )}
          </div>
          <div className="csTop">
            <span>1080 × {sizes[size].height} · JPG</span>
            <button
              className="text"
              disabled={!available}
              onClick={() => output("download")}
            >
              <Download /> Download
            </button>
          </div>
          <div className="csSwitch" role="group" aria-label="Graphic size">
            {Object.entries(sizes).map(([key, options]) => (
              <button
                disabled={busy}
                key={key}
                aria-pressed={size === key}
                onClick={() => setDesign({ ...design, size: key })}
              >
                {options.name}
                <small>{options.ratio}</small>
              </button>
            ))}
          </div>
          <div className="csPalette">
            <i
              style={{ background: design.reverse ? kit.accent : kit.primary }}
            />
            <i
              style={{ background: design.reverse ? kit.primary : kit.accent }}
            />
            <span>{c.creativeKit ? "Brand kit" : "Default colors"}</span>
            <button
              className="text"
              disabled={busy}
              onClick={() => update({ reverse: !design.reverse })}
            >
              <ArrowLeftRight /> Swap
            </button>
          </div>
        </div>
        <div className="csForm">
          <div className="csSwitch" role="group" aria-label="Template">
            {Object.entries(layouts).map(([key, name]) => {
              const Icon = icons[key];
              return (
                <button
                  disabled={busy}
                  key={key}
                  aria-pressed={layout === key}
                  onClick={() => {
                    if (key === layout) return;
                    setReplace(false);
                    update({ layout: key });
                  }}
                >
                  <Icon size={17} />
                  {name}
                </button>
              );
            })}
          </div>
          <label>
            Headline
            <textarea
              rows="2"
              disabled={busy}
              value={design.headline}
              onChange={(e) => update({ headline: e.target.value })}
            />
          </label>
          <label>
            Supporting text
            <input
              placeholder="Optional"
              disabled={busy}
              value={design.detail}
              onChange={(e) => update({ detail: e.target.value })}
            />
          </label>
          <div className="csPair">
            <label>
              Call to action
              <input
                placeholder="Optional"
                disabled={busy}
                value={design.cta}
                onChange={(e) => update({ cta: e.target.value })}
              />
            </label>
            <label>
              Brand name
              <input
                disabled={busy}
                value={design.byline}
                onChange={(e) => update({ byline: e.target.value })}
              />
            </label>
          </div>
          <div>
            <div className="csTop">
              <strong>Photo</strong>
              <input
                type="file"
                ref={input}
                disabled={busy}
                hidden
                accept="image/png,image/jpeg,image/webp"
                onChange={chooseFile}
              />
              <button
                className="text"
                disabled={busy}
                onClick={() => input.current.click()}
              >
                <ImagePlus /> Choose file
              </button>
            </div>
            <Photos
              busy={busy}
              sources={file ? [file, ...sources] : sources}
              selected={source}
              onPick={pick}
            />
            {source ? (
              <label className="csCrop">
                Crop position
                <input
                  disabled={busy}
                  type="range"
                  min="0"
                  max="100"
                  value={design.position}
                  onChange={(e) => update({ position: Number(e.target.value) })}
                />
              </label>
            ) : (
              <small>
                Choose a file or a client upload. External images aren’t
                fetched.
              </small>
            )}
            {source && p.media.includes(source) && (
              <label className="csReplace">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={replace}
                  onChange={(e) => setReplace(e.target.checked)}
                />{" "}
                Replace the attached source photo
              </label>
            )}
          </div>
          <CreditPlanner {...{ c, design, kit, busy }} />
        </div>
      </div>
      <div
        className="csFooter"
        style={comparing ? { display: "none" } : undefined}
      >
        <small role="status">
          {used
            ? "Saved: " +
              Object.keys(saved)
                .map((k) => sizes[k].name)
                .join(", ")
            : "Saves to this client’s library. Nothing is published."}
        </small>
        <div className="csBtns">
          <button
            className="btn"
            disabled={!available || used === 3}
            onClick={() => output("set")}
          >
            {used === 3 ? (
              <>
                <Check /> All sizes saved
              </>
            ) : used ? (
              "Save remaining sizes"
            ) : (
              "Save 3 sizes"
            )}
          </button>
          <button
            className="btn primary"
            disabled={!available}
            onClick={() => output("attach")}
          >
            <Plus />
            {saved[size] ? "Attach graphic" : "Save & attach"}
          </button>
        </div>
      </div>
    </div>
  );
}
