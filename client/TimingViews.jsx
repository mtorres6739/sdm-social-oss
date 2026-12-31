import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  RefreshCw,
  Search,
} from "lucide-react";
import { timingFilters, timingRows, suggestions } from "./timing.js";
import { Photo, usePhotos } from "./ReviewPhotos.jsx";
import "./timing.css";

const stamp = (when) => (when ? when.replace("T", " · ") : "No time");
const count = (n, s) => n + " " + s + (n === 1 ? "" : "s");
const warnings = (i) =>
  [
    ...i.reasons,
    i.later && "Outside 30 days",
    i.clash && "Saved time conflict",
    i.repeat && "Repeated copy",
    i.needsTime && "Needs a future time",
  ]
    .filter(Boolean)
    .join(" · ");
function summary(r) {
  if (r.paused) return r.reason + " · Paused";
  return [
    r.approved + " approved",
    r.eligible + " eligible",
    r.needsTime &&
      r.needsTime + (r.needsTime === 1 ? " needs time" : " need time"),
    r.conflicts && count(r.conflicts, "conflict"),
    r.repeats && r.repeats + " repeated",
    r.flagged && r.flagged + " to fix",
    r.uncertain
      ? "Check calendar"
      : r.upcoming === 0
        ? "14-day gap"
        : count(r.upcoming, "scheduled post") + " in 14 days",
    r.state === "partial"
      ? r.planned + " in plan · " + r.retired + " outdated"
      : r.state === "current"
        ? r.planned + " in private plan"
        : r.state === "stale"
          ? "Plan outdated"
          : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
export function TimingRoster({
  data,
  view,
  update,
  select,
  previous,
  reload,
  work,
}) {
  const { query, filter, limit } = view;
  const list = useRef(null);
  const rows = timingRows(data.rows, query, filter);
  useEffect(() => {
    if (!view.last) return;
    const element = [...list.current.querySelectorAll("button[data-ref]")].find(
      (b) => b.dataset.ref === view.last,
    );
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <>
      <div className="prepSearch">
        <label className="search">
          <Search size={15} />
          <input
            aria-label="Find scheduling client"
            value={query}
            type="search"
            placeholder="Find a client…"
            onChange={(e) =>
              update({ query: e.target.value, limit: 10, last: null })
            }
          />
        </label>
        <button className="btn exEntry" onClick={() => work(view)}>
          {view.workReturn && view.query === view.workReturn.previous.query
            ? "Back to work queue"
            : "Work queue"}
        </button>
        <button className="text" onClick={reload}>
          <RefreshCw size={13} />
          Refresh
        </button>
      </div>
      <div
        className="prepTabs"
        role="group"
        aria-label="Filter scheduling work"
      >
        {Object.entries(timingFilters).map(([k, title]) => (
          <button
            key={k}
            aria-pressed={filter === k}
            onClick={() => update({ filter: k, limit: 10, last: null })}
          >
            {title} <b>{timingRows(data.rows, query, k).length}</b>
          </button>
        ))}
      </div>
      <small>
        {count(rows.length, "client")} · Last post import:{" "}
        {data.postsSyncedAt
          ? new Date(data.postsSyncedAt).toLocaleString()
          : "unknown"}
        . Gaps mean no saved future Scheduled posts in the next 14 client-local
        days.
      </small>
      <div
        className="prepList acList"
        tabIndex={0}
        aria-label="Scheduling clients"
        role="region"
        ref={list}
      >
        {!rows.length && <p>No matching clients. Try another filter.</p>}
        {rows.slice(0, limit).map((r) => (
          <div className="prepRow" key={r.ref}>
            <span>
              <strong>{r.name}</strong>
              <small>{summary(r)}</small>
            </span>
            {!r.paused && (
              <button
                className="text"
                data-ref={r.ref}
                aria-label={
                  (r.planned
                    ? "View plan"
                    : r.eligible
                      ? "Plan times"
                      : "Inspect") +
                  " · " +
                  r.name
                }
                onClick={() => select(r)}
              >
                {r.planned
                  ? "View plan"
                  : r.eligible
                    ? "Plan times"
                    : "Inspect"}{" "}
                <ChevronRight size={14} />
              </button>
            )}
          </div>
        ))}
        {rows.length > limit && (
          <button
            className="text"
            onClick={() => update({ limit: limit + 10 })}
          >
            Show more clients
          </button>
        )}
      </div>
      <p>
        Plan up to 12 local approvals for one client. Private plans do not
        change posts, reserve slots or schedule anything.
      </p>
      <button className="text timingBack" onClick={previous}>
        <ArrowLeft size={14} />
        {view.previous?.daily ? "Daily follow-up" : "Approval center"}
      </button>
    </>
  );
}

function Calendar({ days, slots }) {
  const rows = new Map();
  for (const s of slots)
    if (s.when) {
      const day = s.when.slice(0, 10);
      rows.set(day, (rows.get(day) || 0) + 1);
    }
  return (
    <div className="timingPreview" aria-label="30-day calendar" role="group">
      <small>
        <span className="tmScheduled" /> Scheduled <span className="tmPlan" />{" "}
        Proposed <span className="tmOccupied" /> Other booked date
      </small>
      <div className="tmCalendar">
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((w) => (
          <small key={w}>{w}</small>
        ))}
        {days.map(({ day, weekday, scheduled, occupied }, i) => {
          const date =
            day.slice(-2) === "01" || i === 0
              ? new Date(day + "T12:00Z").toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  timeZone: "UTC",
                })
              : Number(day.slice(-2));
          const proposed = rows.get(day) || 0;
          const label =
            day +
            ": " +
            scheduled +
            " scheduled, " +
            proposed +
            " proposed" +
            (occupied && !scheduled ? ", other booking" : "");
          return (
            <div
              key={day}
              style={i === 0 ? { gridColumnStart: weekday + 1 } : undefined}
              title={label}
              aria-label={label}
              className={proposed ? "tmActive" : ""}
            >
              {date}
              <span>
                {scheduled > 0 ? (
                  <b className="tmScheduled">{scheduled}</b>
                ) : occupied ? (
                  <b className="tmOccupied" />
                ) : null}
                {proposed > 0 && <b className="tmPlan">{proposed}</b>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
function useSpotlight(key) {
  const el = useRef(null);
  useEffect(() => {
    if (el.current) {
      el.current.focus({ preventScroll: true });
      el.current.scrollIntoView({ block: "nearest" });
    }
  }, [key]);
  return (item) =>
    key === item.key ? { ref: el, tabIndex: -1, "data-spotlight": "true" } : {};
}
export function Planner({
  detail,
  selection,
  change,
  preview,
  back,
  open,
  saved,
}) {
  const { items, row, days } = detail;
  const highlight = useSpotlight(detail.focus);
  const { keys, edits } = selection;
  const slots = suggestions(detail, keys, edits);
  const eligible = items.filter((i) => i.eligible);
  function toggle(item) {
    const next = keys.filter((k) => k !== item.key);
    if (next.length === keys.length) next.push(item.key);
    const overrides = { ...edits };
    delete overrides[item.key];
    change({ keys: next, edits: overrides });
  }
  return (
    <>
      <div>
        <h3>{row.name}</h3>
        <small>
          {row.zone} · {days[0].day} to {days.at(-1).day}
        </small>
        <p>{summary(row)}</p>
      </div>
      {row.uncertain ? (
        <p role="alert">
          Check unresolved calendar records first. Coverage and safe openings
          can’t be established from saved data.
        </p>
      ) : (
        <>
          {row.state === "stale" && (
            <p className="prepNotes">
              Saved plan outdated. Make a new preview before replacing it.
            </p>
          )}
          {detail.focus && detail.saved && (
            <small>
              Review the highlighted approval. Verified entries from the current
              plan are prefilled; check the selection before replacing it.
            </small>
          )}
          <Calendar days={days} slots={slots} />
          <small>
            Suggestions keep valid, non-conflicting times. Other selections use
            open weekdays at 09:00 from tomorrow, spread across the window.
            Adjust any time below. The calendar shows saved dates and the
            proposal separately.
          </small>
        </>
      )}
      {eligible.length > 0 && (
        <div className="acSelect">
          <button
            className="text tmSelect"
            onClick={() =>
              change({
                keys: [
                  ...new Set([...keys, ...eligible.map((i) => i.key)]),
                ].slice(0, 12),
                edits,
              })
            }
          >
            {keys.length
              ? "Fill selection"
              : "Select first " + Math.min(12, eligible.length)}
          </button>
          {keys.length > 0 && (
            <button
              className="text"
              onClick={() => {
                if (
                  !Object.keys(edits).length ||
                  window.confirm("Clear selected posts and edited times?")
                )
                  change({ keys: [], edits: {} });
              }}
            >
              Clear
            </button>
          )}
          {detail.saved && (
            <button className="text" onClick={saved}>
              View saved plan
            </button>
          )}
        </div>
      )}
      <div
        className="prepList tmPosts"
        tabIndex={0}
        role="region"
        aria-label="Approved posts to plan"
      >
        {!items.length && <p>No visible approved posts.</p>}
        {items.map((i, j) => {
          const s = slots.find((x) => x.key === i.key);
          return (
            <div key={i.key} className="tmChoice" {...highlight(i)}>
              <label className="prepRow">
                <input
                  type="checkbox"
                  checked={!!s}
                  disabled={!i.eligible || (!s && keys.length >= 12)}
                  onChange={() => toggle(i)}
                />
                <span>
                  <small>
                    {j + 1}. {stamp(i.when)} ·{" "}
                    {i.channels.join(", ") || "Check destinations"} ·{" "}
                    {i.photos ? count(i.photos, "photo") : "Text only"}
                  </small>
                  <strong>
                    {i.caption.length > 200
                      ? i.caption.slice(0, 200) + "…"
                      : i.caption || "No caption"}
                  </strong>
                  {warnings(i) && (
                    <small className="acIssue">{warnings(i)}</small>
                  )}
                </span>
              </label>
              {s && (
                <label className="tmTime">
                  Proposed time
                  <input
                    data-number={j + 1}
                    aria-label={"Proposed time for post " + (j + 1)}
                    type="datetime-local"
                    min={days[0].day + "T00:00"}
                    max={days.at(-1).day + "T23:59"}
                    value={s.when}
                    onChange={(e) =>
                      change({
                        ...selection,
                        edits: { ...edits, [i.key]: e.target.value },
                      })
                    }
                  />
                  <small>
                    {!s.when
                      ? "Choose a time"
                      : s.when === i.when
                        ? "Keep approved time"
                        : "New approval needed"}
                  </small>
                </label>
              )}
            </div>
          );
        })}
      </div>
      <div className="prepFoot">
        <button className="btn" onClick={back}>
          Clients
        </button>
        {!!items.length && (
          <button className="text" onClick={() => open()}>
            Open approved posts
          </button>
        )}
        {eligible.length > 0 && (
          <button
            className="btn primary"
            disabled={!slots.length || slots.some((s) => !s.when)}
            onClick={() => preview(slots)}
          >
            Preview plan · {slots.length}/12
          </button>
        )}
      </div>
    </>
  );
}
export function PlanSheet({
  summary,
  focus,
  saved,
  back,
  edit,
  submit,
  open,
  onRevoked,
}) {
  const { items, zone, name, days, configured } = summary;
  const highlight = useSpotlight(focus);
  const ordered = [...items].sort((a, b) =>
    a.proposed.localeCompare(b.proposed),
  );
  const [images, retry] = usePhotos(items, onRevoked);
  const [loaded, setLoaded] = useState(new Set());
  const ready = items.every((i) =>
    i.media.every((src, k) => images.get(src) && loaded.has(i.key + ":" + k)),
  );
  const changed = items.filter((i) => i.when !== i.proposed).length;
  return (
    <>
      <div>
        <h3>{name}</h3>
        <small>
          {zone} · {saved ? "Saved private plan" : "Private preview"} ·{" "}
          {count(items.length, "post")}
        </small>
        <p>
          {changed
            ? changed +
              " time change" +
              (changed === 1 ? " needs" : "s need") +
              " fresh approval. "
            : "Approved times kept. "}
          Nothing here schedules a post.
        </p>
      </div>
      {saved && summary.retired > 0 && (
        <p className="prepNotes">
          {summary.retired} outdated{" "}
          {summary.retired === 1 ? "entry is" : "entries are"} hidden. Only
          revalidated times are shown. Revise the plan to replace it.
        </p>
      )}
      {!saved && summary.replacing > 0 && (
        <div className="prepNotes">
          This replaces the entire{" "}
          {summary.state === "stale" ? "outdated " : ""}
          {summary.replacing}-post plan. {summary.removed} omitted from the
          previous plan.
        </div>
      )}
      <Calendar
        days={days}
        slots={ordered.map((i) => ({ when: i.proposed }))}
      />
      <ol
        className="prepList acSummary tmPosts"
        tabIndex={0}
        aria-label="Chronological timing plan"
      >
        {ordered.map((i, j) => (
          <li key={i.key} {...highlight(i)}>
            <strong>
              Plan slot {j + 1} · {stamp(i.proposed)}
            </strong>
            <small>
              {i.channels.join(", ")} ·{" "}
              {i.when === i.proposed
                ? "Approved time kept"
                : (i.when ? "Was " + stamp(i.when) : "No previous time") +
                  " · Needs new approval"}
            </small>
            {i.repeat && (
              <small className="acIssue">
                Repeated caption in this client’s active posts. Check the
                wording.
              </small>
            )}
            <p className="acCopy">{i.caption}</p>
            {i.media.length ? (
              <div className="acPhotos">
                {i.media.map((src, k) => (
                  <Photo
                    key={k}
                    {...{ src, images, retry }}
                    alt={"Plan slot " + (j + 1) + ", photo " + (k + 1)}
                    mark={(ok) =>
                      setLoaded((old) => {
                        const next = new Set(old);
                        const key = i.key + ":" + k;
                        if (ok) next.add(key);
                        else next.delete(key);
                        return next;
                      })
                    }
                  />
                ))}
              </div>
            ) : (
              <small>Text only · Check network requirements.</small>
            )}
            {saved && (
              <button
                className="text tmEdit"
                aria-label={
                  (i.when === i.proposed
                    ? "Open approved post"
                    : "Try time in editor") +
                  " · " +
                  name +
                  " · Plan slot " +
                  (j + 1)
                }
                onClick={() => open(i)}
                disabled={
                  !i.media.every(
                    (src, k) => images.get(src) && loaded.has(i.key + ":" + k),
                  )
                }
              >
                {i.when === i.proposed
                  ? "Open approved post"
                  : "Try time in editor"}{" "}
                <ChevronRight size={14} />
              </button>
            )}
          </li>
        ))}
      </ol>
      <small>
        {!configured && "No saved agency connection. "}
        {!ready ? "Check all photos first. " : null}
        {saved
          ? "Opens an unsaved editor. Saving a post can invalidate this plan."
          : "Only the agency can see this plan. No change to dates, approvals or live schedules."}
      </small>
      <div className="prepFoot">
        <button className="btn" onClick={back}>
          {saved ? "Clients" : "Edit times"}
        </button>
        {saved ? (
          <button className="btn primary" onClick={edit}>
            Revise plan
          </button>
        ) : (
          <button className="btn primary" disabled={!ready} onClick={submit}>
            <CalendarDays size={14} />
            {summary.replacing
              ? "Replace private plan"
              : "Confirm private plan"}
          </button>
        )}
      </div>
    </>
  );
}
