import React, { useState, useEffect, useRef } from "react";
import { Feed } from "./PostStudio.jsx";
import { CalendarDays, ArrowRight, ImageOff } from "lucide-react";
import { monthName } from "./analytics.js";
import { nearestPostMonth } from "./calendar-recovery.js";
import "./calendar-recovery.css";

export function CalendarCheck({ c, posts, source, select, change, review }) {
  const omitted = c.calendarCheck.omitted;
  const imported = posts.filter((p) =>
    p.calendarSource.startsWith("Profile "),
  ).length;
  const counts = new Map();
  for (const p of posts)
    counts.set(p.calendarSource, (counts.get(p.calendarSource) || 0) + 1);
  return (
    <section className="calendarCheck" aria-label="Calendar source check">
      <div className="checkText">
        <h2>{c.name} · Agency preview</h2>
        <p role="status">
          {posts.length
            ? posts.length - imported + " local · " + imported + " imported"
            : "No previewable posts saved here."}
          {omitted > 0 && " · " + omitted + " archived or unresolved"}
        </p>
        <p>
          {c.matchState === "pending"
            ? "Your choices are saved. Finish verification here to check the match."
            : c.matchState === "unassigned"
              ? "No posting profile is assigned."
              : "Imported posts are grouped by posting profile, not verified client ownership."}{" "}
          Read only. Sharing and publishing are paused.
        </p>
        {c.calendarCheck.related.map((x) => (
          <button key={x.id} className="text" onClick={() => change(x.id)}>
            {x.suggested ? "Possible match" : "Related imports"} · View {x.name}{" "}
            calendar <ArrowRight size={14} />
          </button>
        ))}
      </div>
      <div className="checkControls">
        {counts.size > 1 && (
          <select
            aria-label="Calendar source"
            value={source}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">All saved sources ({posts.length})</option>
            {[...counts].map(([label, count]) => (
              <option key={label} value={label}>
                {label} ({count})
              </option>
            ))}
          </select>
        )}
        {review && (
          <button className="btn" onClick={() => review(c.id)}>
            {c.matchState === "pending"
              ? "Finish verification"
              : "Review match"}
          </button>
        )}
      </div>
    </section>
  );
}

export function EmptyMonth({
  month,
  filtered,
  posts,
  reset,
  openMonth,
  openUndated,
}) {
  if (!posts.length) return null;
  const nearest = nearestPostMonth(filtered, month);
  if (nearest === month) return null;
  const undated = filtered.filter((p) => !p.when).length;
  return (
    <div className="calendarJump">
      <span>
        {!filtered.length
          ? "No posts match these filters."
          : nearest
            ? "No matching posts in " + monthName(month) + "."
            : "No matching posts with calendar dates."}
      </span>
      {!filtered.length ? (
        <button className="btn" onClick={reset}>
          Clear filters
        </button>
      ) : nearest ? (
        <button
          className="btn"
          onClick={() => openMonth(new Date(nearest + "-01T12:00"))}
        >
          <CalendarDays />
          Show {monthName(nearest)}
        </button>
      ) : undated > 0 ? (
        <button className="btn" onClick={openUndated}>
          View undated ({undated})
        </button>
      ) : null}
    </div>
  );
}

// Pass decoded images only to a mounted tile for the identical revision.
// No persistent cache or document events. Each view owns its own blob URL.
const decodedPhoto = new EventTarget();

// Only render the same-origin authenticated selector produced by the
// held calendar. Never fall back to loading an arbitrary post URL.
export function CalendarPhoto({ src, alt, onRevoked, thumbnail = false }) {
  const box = useRef(null);
  const [image, show] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const valid =
    typeof src === "string" &&
    /^\/api\/agency\/calendar-photo\/[a-z0-9_-]+\/[a-f0-9]{64}-\d+$/i.test(src);
  useEffect(() => {
    let active = true,
      recovered = false,
      blob;
    function display(bytes) {
      if (blob) URL.revokeObjectURL(blob);
      blob = URL.createObjectURL(bytes);
      fail(false);
      show({ url: blob, bytes });
    }
    function recover({ detail }) {
      if (
        !active ||
        detail.src !== src ||
        box.current?.querySelector("img")?.naturalWidth
      )
        return;
      recovered = true;
      observer.disconnect();
      display(detail.bytes);
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!active || recovered || !entry.isIntersecting) return;
      observer.disconnect();
      if (!valid) return fail(true);
      fetch(src, { cache: "no-store", redirect: "error" })
        .then(async (r) => {
          if (r.status === 401 || r.status === 403) return onRevoked();
          if (!r.ok || !r.headers.get("content-type")?.startsWith("image/jpeg"))
            throw Error();
          const bytes = await r.blob();
          if (active && !recovered) display(bytes);
        })
        .catch(() => {
          if (active && !recovered) fail(true);
        });
    });
    if (thumbnail && valid) decodedPhoto.addEventListener("loaded", recover);
    observer.observe(box.current);
    return () => {
      active = false;
      decodedPhoto.removeEventListener("loaded", recover);
      observer.disconnect();
      if (blob) URL.revokeObjectURL(blob);
    };
  }, [src, attempt, thumbnail]);
  return (
    <span
      className={thumbnail ? "heldPhoto thumb" : "heldPhoto"}
      ref={box}
      tabIndex={thumbnail ? undefined : -1}
    >
      {!thumbnail && (
        <span className="photoAnnouncement" role="status">
          {failed
            ? "Photo unavailable"
            : loaded
              ? attempt
                ? "Photo restored"
                : "Photo loaded"
              : "Loading photo"}
        </span>
      )}
      {failed ? (
        thumbnail ? (
          <span
            className="mediaFailure"
            role="img"
            aria-label="Photo unavailable"
            title="Photo unavailable"
          >
            <ImageOff size={16} aria-hidden="true" />
            <span>Photo unavailable</span>
          </span>
        ) : (
          <span className="failedPhoto">
            <small>Photo unavailable</small>
            {valid && (
              <button
                type="button"
                className="btn"
                aria-label={"Retry photo: " + alt}
                onClick={() => {
                  box.current.focus({ preventScroll: true });
                  show(null);
                  setLoaded(false);
                  fail(false);
                  retry((n) => n + 1);
                }}
              >
                Retry photo
              </button>
            )}
          </span>
        )
      ) : image ? (
        <img
          key={image.url}
          src={image.url}
          onLoad={() => {
            if (thumbnail) return;
            setLoaded(true);
            decodedPhoto.dispatchEvent(
              new CustomEvent("loaded", {
                detail: { src, bytes: image.bytes },
              }),
            );
          }}
          alt={alt}
          draggable={false}
          onError={() => fail(true)}
        />
      ) : (
        <small aria-label="Loading photo">…</small>
      )}
    </span>
  );
}

function PreviewCard({ p, c, Badge, name, Logo, onRevoked }) {
  const [network, select] = useState("");
  const channels = p.historicalChannels;
  const platform = channels.includes(network) ? network : channels[0] || "";
  return (
    <section className="previewCard">
      <div className="feedTabs" role="group" aria-label="Preview network">
        <Badge s={p.status} />
        {channels.map((key) => (
          <button
            key={key}
            className="choice"
            aria-pressed={key === platform}
            onClick={() => select(key)}
          >
            <Logo platform={key} />
            {name(key)}
          </button>
        ))}
      </div>
      <Feed
        c={{ zone: c.zone, name: p.calendarSource }}
        p={p}
        group={{ platform, accounts: [] }}
        caption={p.caption}
        name={name}
        Logo={Logo}
        Media={CalendarPhoto}
        saved
        onRevoked={onRevoked}
      />
    </section>
  );
}

export function CalendarPreviewList({ list, review, ...props }) {
  return (
    <div className="savedPreview">
      <p>Read-only preview · Layout and cropping may differ by network.</p>
      {review && list.some((p) => p.unavailable > 0) && (
        <p className="attachmentHint">
          Only photos linked to this workspace’s own library can appear here.
          Verification doesn’t restore missing files.{" "}
          <button className="text" onClick={() => review(props.c.id)}>
            {props.c.matchState === "pending"
              ? "Finish verification"
              : "Review match"}
          </button>
        </p>
      )}
      {!list.length && <p>No matching posts.</p>}
      {list.map((p) => (
        <PreviewCard key={p.id} p={p} {...props} />
      ))}
    </div>
  );
}
