import React, { useState, useEffect, useRef } from "react";
import { ArrowLeft, ChevronRight, Search, RefreshCw } from "lucide-react";
import { followRequest } from "./follow.js";
import { timingPost } from "./timing.js";
import { Photo, usePhotos } from "./ReviewPhotos.jsx";
import {
  kinds,
  todayLabels,
  workList,
  workTotals,
  samePreflight,
  timeLeft,
} from "./execution.js";
import "./execution.css";

const path = "/api/agency/execution";
const stamp = (s) => (s ? s.replace("T", " · ") : "No valid time");
const imported = (value) =>
  value ? new Date(value).toLocaleString() : "unknown";
const label = (kind) => (kind === "exception" ? "Fix first" : kinds[kind]);
const plural = (n, noun) => n + " " + noun + (n === 1 ? "" : "s");
function due(task, now) {
  if (!task.at || task.at <= now + 60000) return "";
  const minutes = Math.ceil((task.at - now) / 60000);
  return minutes > 1440
    ? ""
    : minutes < 60
      ? " · " + minutes + " min away"
      : " · " + Math.floor(minutes / 60) + "h " + (minutes % 60) + "m away";
}
function Counts({ values }) {
  return (
    <div className="exCounts">
      {Object.entries(todayLabels).map(([key, title]) => (
        <span key={key}>
          <b>{values[key]}</b>
          {title}
        </span>
      ))}
    </div>
  );
}
function ClientDay({ row, plan }) {
  return (
    <div className="prepRow exDay">
      <div>
        <strong>{row.name}</strong>
        {row.paused ? (
          <small>{row.reason}</small>
        ) : (
          <>
            <small>
              {row.day} · {row.zone}
            </small>
            {!row.today && (
              <small className="acIssue">
                Check calendar · Counts withheld
              </small>
            )}
            {row.retired > 0 && (
              <small className="acIssue">{row.retired} outdated in plan</small>
            )}
          </>
        )}
      </div>
      {row.today && <Counts values={row.today} />}
      {!row.paused && (
        <button
          className="text"
          aria-label={"Inspect plan · " + row.name}
          onClick={() => plan(row)}
        >
          Inspect plan
        </button>
      )}
    </div>
  );
}
function Queue({ data, view, update, inspect, plan, previous, reload }) {
  const { query, filter, limit, last } = view;
  const { counts, rows, checks, byClient, clients } = workList(
    data,
    query,
    filter,
  );
  const totals = workTotals(data.rows);
  const list = useRef(null);
  useEffect(() => {
    if (!last) return;
    const target = [...list.current.querySelectorAll("[data-job]")].find(
      (el) => el.dataset.job === last,
    );
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <>
      <div className="exToday">
        <div>
          <strong>Today across the agency</strong>
          <small>
            Local dates · {totals.included}/{data.rows.length} clients
          </small>
        </div>
        {totals.included ? (
          <Counts values={totals} />
        ) : (
          <small>Counts unavailable · Check client calendars</small>
        )}
      </div>
      <small>
        Private plans can overlap approvals. Scheduled counts future bookings.
        Published uses saved status by planned date, not proof of delivery.
      </small>
      <div className="prepSearch">
        <label className="search">
          <Search size={15} />
          <input
            type="search"
            aria-label="Search scheduling work"
            placeholder="Find a client…"
            value={query}
            onChange={(e) =>
              update({ query: e.target.value, limit: 10, last: null })
            }
          />
        </label>
        <button className="text" onClick={reload}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>
      <div
        className="prepTabs"
        role="group"
        aria-label="Filter scheduling work"
      >
        {Object.entries({
          all: "All posts",
          ...kinds,
          today: "Client days",
          checks: "Check plans",
        }).map(([key, title]) => (
          <button
            key={key}
            aria-pressed={key === filter}
            onClick={() => update({ filter: key, limit: 10, last: null })}
          >
            {title} <b>{counts[key] ?? (key === "today" ? clients : checks)}</b>
          </button>
        ))}
      </div>
      <small role="status">
        {plural(rows.length, byClient ? "client" : "post")} ·{" "}
        {filter === "checks"
          ? "Paused clients, uncertain calendars and outdated plans"
          : byClient
            ? "Client-local dates, sorted by name"
            : "Next 24 hours first, then exceptions and coverage gaps"}
      </small>
      <div
        className="prepList acList exList"
        role="region"
        aria-label="Scheduling work"
        tabIndex={0}
        ref={list}
        key={filter}
      >
        {!rows.length && <p>No matches. Try another filter or client.</p>}
        {rows.slice(0, limit).map(({ row, task }) =>
          task ? (
            <div className="prepRow" key={task.key}>
              <span>
                <strong>{row.name}</strong> · Post {task.number}
                <small>
                  {task.changed ? "Proposed: " : ""}
                  {stamp(task.when)} · {row.zone}
                  {due(task, data.checkedAt)}
                </small>
                <small className={task.kind === "exception" ? "acIssue" : ""}>
                  {[
                    label(task.kind),
                    ...task.reasons,
                    task.repeat && "Repeated copy",
                    task.planned && "In plan",
                    row.upcoming === 0 && "14-day gap",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
              <button
                className="text"
                data-job={task.key}
                aria-label={
                  "Preflight · " + row.name + " · Post " + task.number
                }
                onClick={() => inspect(row, task)}
              >
                Preflight <ChevronRight size={14} />
              </button>
            </div>
          ) : (
            <ClientDay key={row.ref} {...{ row, plan }} />
          ),
        )}
        {rows.length > limit && (
          <button
            className="text"
            onClick={() => update({ limit: limit + 10 })}
          >
            Show more {byClient ? "clients" : "posts"}
          </button>
        )}
      </div>
      <small>
        Ready means saved checks passed, not live eligibility. Last post import:{" "}
        {imported(data.postsSyncedAt)}.
      </small>
      <button className="text timingBack" onClick={previous}>
        <ArrowLeft size={14} /> Scheduling center
      </button>
    </>
  );
}
function Brief({ detail, back, refresh, plan, handoff, onRevoked }) {
  const i = detail.item;
  const [items] = useState([i]);
  const [images, retry] = usePhotos(items, onRevoked),
    [loaded, update] = useState(new Set());
  const ready =
    i.media.length === i.photos &&
    i.media.every((src, n) => images.get(src) && loaded.has(n));
  return (
    <>
      <div className="prepIntro">
        <div>
          <h3>
            {i.name} · Post {i.number}
          </h3>
          <small>
            {i.zone} · Last post import: {imported(i.postsSyncedAt)}
          </small>
        </div>
        <button className="text" onClick={refresh}>
          <RefreshCw size={13} /> Recheck
        </button>
      </div>
      <div className="exImpact">
        <strong>
          {label(i.kind)} · {i.changed ? "Proposed" : "Approved"} time
        </strong>
        <h3>
          {stamp(i.proposed)}
          {i.offset ? " UTC" + i.offset : ""}
        </h3>
        {i.changed && (
          <p>
            Approved version:{" "}
            {i.invalidOriginal ? "Invalid local time" : stamp(i.when)}. Saving
            the proposed time requires new approval.
          </p>
        )}
        {i.utc && <small>UTC: {stamp(i.utc.slice(0, 16))}</small>}
        {i.kind === "later" && (
          <p>Outside the current 30-day planning window.</p>
        )}
        {i.reasons.length > 0 && (
          <p className="acIssue">{i.reasons.join(" · ")}</p>
        )}
        {i.repeat && (
          <small>Repeated caption · Check for intentional reuse.</small>
        )}
      </div>
      <div
        className="prepList exProof"
        tabIndex={0}
        role="region"
        aria-label="Post and destination details"
      >
        <strong>
          1 post · {plural(i.destinations, "destination")} ·{" "}
          {plural(i.photos, "attachment")}
        </strong>
        <small>
          {i.channels.join(", ") || "No verified destinations"}
          {i.channels.length < i.destinations
            ? " · Some destinations unverified"
            : ""}
        </small>
        <p className="acCopy">{i.caption || "No caption"}</p>
        {i.media.length ? (
          <div className="acPhotos">
            {i.media.map((src, n) => (
              <Photo
                key={n}
                {...{ src, images, retry }}
                alt={"Photo " + (n + 1)}
                mark={(ok) =>
                  update((old) => {
                    const next = new Set(old);
                    if (ok) next.add(n);
                    else next.delete(n);
                    return next;
                  })
                }
              />
            ))}
          </div>
        ) : (
          <small>
            {i.photos
              ? "Attachments withheld. Verify in Approvals."
              : "Text only. Check network requirements."}
          </small>
        )}
      </div>
      <small>
        {i.planned ? "In the private plan. " : ""}
        {i.otherPlans} other active in plan · {i.retired} outdated.{" "}
        {i.actionable
          ? "A separate scheduling action would send the approved caption to Zernio for the listed destinations" +
            (i.photos ? " and upload " + plural(i.photos, "photo") : "") +
            ". "
          : ""}
        No live checks or scheduling here.{" "}
        {i.actionable && !ready ? "Verify every photo to continue." : ""}
      </small>
      <div className="prepFoot">
        <button className="btn" onClick={back}>
          Work queue
        </button>
        <button className="text" onClick={plan}>
          Inspect plan
        </button>
        {i.actionable && (
          <button className="btn primary" disabled={!ready} onClick={handoff}>
            {i.changed ? "Try time in editor" : "Open approved post"}
          </button>
        )}
      </div>
    </>
  );
}

export default function ExecutionCenter({
  Modal,
  resume,
  open,
  request,
  roster,
  previous,
  plan,
  close,
  onRevoked,
}) {
  const [view, set] = useState({ filter: "all", limit: 10, ...resume });
  const [data, list] = useState(null),
    [detail, show] = useState(null),
    [message, note] = useState(""),
    [busy, wait] = useState(true),
    [hidden, hide] = useState(document.hidden);
  const body = useRef(null),
    generation = useRef(0),
    quietRead = useRef(null),
    active = useRef(true),
    revoked = useRef(false);
  const update = (p) => set((v) => ({ ...v, ...p }));
  const current = (n) =>
    n === generation.current &&
    !document.hidden &&
    active.current &&
    !revoked.current;
  const deny = () => {
    revoked.current = true;
    ++generation.current;
    onRevoked();
  };
  const read = (url) => followRequest(request, url, undefined, deny, () => {});
  function leave(fn) {
    ++generation.current;
    fn();
  }
  async function load(text = "", quiet = false) {
    const n = ++generation.current,
      start = performance.now();
    quietRead.current = quiet ? { n, source: data } : null;
    if (!quiet) {
      wait(true);
      show(null);
      list(null);
    }
    try {
      const fresh = await read(path);
      if (!current(n)) return;
      if (!Array.isArray(fresh.rows)) throw Error();
      const end = fresh.rows.reduce(
        (t, r) => Math.min(t, r.deadline ?? Infinity),
        Infinity,
      );
      const snapshot = { ...fresh, start, expires: end };
      if (timeLeft(snapshot, performance.now()) <= 0) throw Error();
      list(snapshot);
      note(text);
    } catch {
      if (current(n)) {
        list(null);
        note("Couldn’t verify scheduling work. Refresh to continue.");
      }
    } finally {
      if (quietRead.current?.n === n) quietRead.current = null;
      if (current(n)) wait(false);
    }
  }
  async function inspect(row, task) {
    const n = ++generation.current,
      start = performance.now();
    update({ last: task.key });
    wait(true);
    note("");
    try {
      const d = await read(
        path +
          "/" +
          row.ref +
          "/preflight?context=" +
          row.context +
          "&item=" +
          task.key,
      );
      if (!current(n)) return;
      const fresh = { ...d, row, task, start };
      if (
        !samePreflight(row, task, d) ||
        timeLeft(fresh, performance.now()) <= 0
      )
        throw Error();
      list(null);
      show(fresh);
    } catch {
      if (current(n))
        return load(
          "That post changed or its checks expired. Choose it again.",
        );
    } finally {
      if (current(n)) wait(false);
    }
  }
  async function handoff() {
    if (!detail?.item.actionable || document.hidden) return;
    const { ref, context, item, proof, expires } = detail;
    const n = ++generation.current;
    wait(true);
    try {
      let id = roster.find((r) => r.healthRef === ref)?.id,
        latest;
      if (!id) {
        latest = await read("/api/clients");
        if (!current(n)) return;
        id = latest.clients.find((r) => r.healthRef === ref)?.id;
      }
      if (!id || timeLeft(detail, performance.now()) <= 0) throw Error();
      const { selection, client } = await read(
        "/api/client/" +
          encodeURIComponent(id) +
          "?execution=" +
          context +
          "&item=" +
          item.key +
          "&expires=" +
          expires +
          "&proof=" +
          proof,
      );
      if (!current(n)) return;
      if (
        selection.ref !== ref ||
        selection.context !== context ||
        selection.proof !== proof ||
        client.id !== id ||
        client.calendarCheck ||
        timeLeft(detail, performance.now()) <= 0
      )
        throw Error();
      const draft = timingPost(item, selection, client);
      open(client, "Approvals", "Approved", view, latest, draft);
    } catch {
      if (current(n))
        return load(
          "The preflight is no longer current. Check the post again.",
        );
    } finally {
      if (current(n)) wait(false);
    }
  }
  useEffect(() => {
    active.current = true;
    const visibility = () => {
      ++generation.current;
      hide(document.hidden);
      list(null);
      show(null);
      note("");
      if (!document.hidden) load();
    };
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      active.current = false;
      ++generation.current;
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    if (busy || hidden || (!data && !detail)) return;
    const n = generation.current;
    if (detail) {
      const timeout = setTimeout(
        () => {
          if (current(n)) load("Preflight expired. Check the post again.");
        },
        Math.max(0, timeLeft(detail, performance.now())),
      );
      return () => clearTimeout(timeout);
    }
    // A quiet read may still be in flight at midnight or the one-minute
    // cutoff. Hide expired counts immediately, even during that read.
    const remaining = timeLeft(data, performance.now());
    const cutoff =
      remaining === Infinity
        ? null
        : setTimeout(
            () => {
              if (document.hidden || !active.current || revoked.current) return;
              if (current(n)) load();
              else if (
                quietRead.current?.n === generation.current &&
                quietRead.current.source === data
              ) {
                list(null);
                wait(true);
              }
            },
            Math.max(0, remaining),
          );
    const refresh = () => {
      if (current(n)) load("", true);
    };
    const timer = setTimeout(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      clearTimeout(cutoff);
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [busy, hidden, data, detail]);
  useEffect(() => {
    if (
      !body.current ||
      busy ||
      hidden ||
      body.current.contains(document.activeElement)
    )
      return;
    body.current.focus({ preventScroll: true });
    body.current.closest(".modal").scrollTop = 0;
  }, [busy, hidden, detail]);
  const inspectPlan = (row) =>
    leave(() =>
      plan(
        view,
        row.ref,
        detail ? { context: row.context, key: detail.task.key } : null,
      ),
    );
  return (
    <Modal
      title={detail ? "Scheduling preflight" : "Scheduling work queue"}
      wide
      close={() => leave(close)}
    >
      <div
        ref={body}
        tabIndex={-1}
        className="prepBody approvalCenter exCenter"
      >
        {hidden ? (
          <p>Return to verify access.</p>
        ) : busy ? (
          <p role="status">Checking saved records…</p>
        ) : (
          <>
            {message && <p role="alert">{message}</p>}
            {detail ? (
              <Brief
                key={detail.proof}
                {...{ detail, handoff }}
                onRevoked={deny}
                refresh={() => inspect(detail.row, detail.task)}
                back={() => load()}
                plan={() => inspectPlan(detail.row)}
              />
            ) : data ? (
              <Queue
                {...{ data, view, update, inspect }}
                reload={() => load()}
                plan={inspectPlan}
                previous={() => leave(previous)}
              />
            ) : (
              <button className="btn" onClick={() => load()}>
                Retry
              </button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
