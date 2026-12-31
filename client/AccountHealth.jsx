import React, { useEffect, useRef, useState } from "react";
import { RefreshCw, ArrowRight, Search, ChevronRight } from "lucide-react";
import {
  amount,
  batchResults,
  categories,
  healthRows,
  reasons,
} from "./health.js";
import { hiddenMedia } from "./calendar-recovery.js";
import "./account-health.css";

function syncNotice(reason) {
  if (reason === "stale")
    return "The review expired or changed. No sync started.";
  if (reason === "uncertain")
    return "The sync reply was lost. No automatic retry was made.";
  return reason
    ? reason + " could not refresh. Check its connection in Settings."
    : "Sync complete.";
}

function Outcomes({ result, rows, dismiss, open }) {
  const list = batchResults(result.groups, rows);
  const count = list.filter((x) => x.status === "Verified").length;
  return (
    <section className="healthResult">
      <div className="healthLine">
        <h2 tabIndex={-1}>
          {count} of {list.length} workspaces verified
        </h2>
        {dismiss && (
          <button className="text" onClick={dismiss}>
            Dismiss
          </button>
        )}
      </div>
      <p role="status">
        {syncNotice(result.reason)} Results reflect the latest saved
        assignments.
      </p>
      <details className="impactList" open={count !== list.length}>
        <summary>Workspace results</summary>
        <ul tabIndex={0}>
          {list.map((x) => (
            <li key={x.id}>
              <strong>{x.name}</strong>
              <div className="healthLine">
                <span>{x.status}</span>
                {open && x.status === "Verified" && (
                  <button
                    className="text"
                    onClick={() => open(x.id, "Calendar")}
                  >
                    Open calendar
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

export function GroupActions({
  snapshot,
  busy,
  modal,
  match,
  verify,
  settings,
}) {
  if (!snapshot || (!snapshot.review.length && !snapshot.pending.length))
    return null;
  return (
    <section className="healthReview">
      <div>
        <h2>Profile verification · agency-wide</h2>
        <p>
          {amount(snapshot.review.length, "group")} to review ·{" "}
          {snapshot.pending.length} saved for verification
        </p>
      </div>
      <div className="healthTools">
        {snapshot.review.length > 0 && (
          <button
            className="btn"
            disabled={busy}
            onClick={() => {
              if (modal || !snapshot.ids) return;
              const groups = snapshot.review.map((group) =>
                group.map((ref) => snapshot.ids.get(ref)),
              );
              match(groups[0][0], {
                batch: { groups, index: 0 },
              });
            }}
          >
            Review groups <ChevronRight size={15} />
          </button>
        )}
        {snapshot.pending.length > 0 &&
          (snapshot.zernio ? (
            <button className="btn primary" disabled={busy} onClick={verify}>
              Verify saved groups ({snapshot.pending.length})
            </button>
          ) : (
            <button className="btn" onClick={settings}>
              Connect Zernio
            </button>
          ))}
      </div>
    </section>
  );
}
function Evidence({ row: r }) {
  if (r.match && r.match !== "confirmed")
    return (
      <small>
        {amount(r.visible, "previewable post")}
        {r.omitted > 0 && " · " + r.omitted + " hidden"}
        {r.excluded > 0 && " · " + hiddenMedia(r.excluded, r.unverifiedLinks)}
      </small>
    );
  return (
    <small>
      {r.connected === null
        ? "Unclear ownership"
        : r.connected + "/" + r.total + " connected"}{" "}
      · {amount(r.visible, "client post")} · {r.attached} with media
      {r.omitted > 0 && " · " + r.omitted + " agency-only"}
      {r.upcoming !== null &&
        r.visible > 0 &&
        " · " + r.upcoming + " scheduled in 14 days"}
    </small>
  );
}
const time = (value) =>
  new Date(value).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
export default function AccountHealth({
  view,
  update,
  request,
  modal,
  onRevoked,
  invalidate,
  match,
  open,
  verify,
  settings,
  selected,
  onRoster,
  reloadOnly = false,
}) {
  const [snapshot, set] = useState(null);
  const [error, fail] = useState("");
  const [busy, checking] = useState(true);
  const [version, reload] = useState(0);
  const toolbar = useRef(null);
  const patch = (change) => {
    invalidate();
    update((old) => ({ ...old, limit: 12, ...change }));
  };
  useEffect(() => {
    let active = true,
      generation = 0,
      waiting = false;
    async function refresh() {
      if (document.hidden) {
        generation++;
        waiting = false;
        if (!modal) invalidate();
        set(null);
        checking(true);
        return;
      }
      if (
        waiting ||
        modal === "matches" ||
        (modal === "verifyReload" && !reloadOnly)
      )
        return;
      const n = ++generation;
      waiting = true;
      checking(true);
      try {
        const read = async (path) => {
          try {
            const value = await request(path);
            if (
              path === "/api/clients" &&
              (!value.agency || value.preview || value.readOnly)
            )
              throw Object.assign(Error("Session changed."), { status: 403 });
            return value;
          } catch (e) {
            if (e.status === 401 || e.status === 403) onRevoked();
            throw e;
          }
        };
        const [data, roster] = await Promise.all([
          read("/api/agency/account-health"),
          !modal && read("/api/clients"),
        ]);
        if (!active || n !== generation || document.hidden) return;
        if (roster) {
          if (!roster.clients.some((c) => c.id === selected))
            return location.reload();
          const ids = new Map(roster.clients.map((c) => [c.healthRef, c.id]));
          if (data.rows.some((r) => !ids.has(r.id)))
            throw Error("Client list changed.");
          onRoster(roster);
          data.ids = ids;
        }
        set(data);
        fail("");
      } catch (e) {
        if (e.status === 401 || e.status === 403) return;
        if (active && n === generation) {
          set(null);
          fail(
            e.status === 409
              ? e.message
              : "Couldn’t check saved accounts. Try again.",
          );
        }
      } finally {
        if (active && n === generation) {
          waiting = false;
          checking(false);
        }
      }
    }
    refresh();
    const timer = setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [version, modal]);
  const { filter, query, limit, result } = view;
  const rows = healthRows(snapshot?.rows || [], filter, query);
  const marker = useRef(view.returnTo);
  useEffect(() => {
    if (!snapshot?.ids || !marker.current || modal) return;
    const target = [...document.querySelectorAll("[data-health]")].find(
      (el) => snapshot.ids.get(el.dataset.health) === marker.current,
    );
    (target || toolbar.current)?.focus();
    marker.current = null;
    update((v) => ({ ...v, returnTo: null }));
  }, [snapshot, modal]);
  useEffect(() => {
    if (!view.focusGroups || modal || busy || (!snapshot?.ids && !error))
      return;
    (
      document.querySelector(".healthTools .primary") ||
      document.querySelector(".healthTools button") ||
      toolbar.current
    )?.focus();
    update((v) => ({ ...v, focusGroups: false }));
  }, [view.focusGroups, modal, busy, snapshot, error]);
  useEffect(() => {
    if (!view.focusResult || modal || busy || (!snapshot && !error)) return;
    (
      document.querySelector(".healthResult h2") ||
      document.querySelector(".healthOutcomeStatus") ||
      toolbar.current
    )?.focus();
    update((v) => ({ ...v, focusResult: false }));
  }, [view.focusResult, modal, busy, snapshot, error]);
  const status = result && !snapshot && (
    <p role="status" className="healthOutcomeStatus" tabIndex={-1}>
      {syncNotice(result.reason)}{" "}
      {error
        ? "Verification status unavailable."
        : "Checking saved match status…"}
    </p>
  );
  if (reloadOnly)
    return snapshot ? (
      <Outcomes result={result} rows={snapshot.rows} />
    ) : (
      status
    );
  const visit = (ref, page) => {
    const id = snapshot?.ids?.get(ref);
    if (!modal && id) open(id, page);
  };
  return (
    <div className="agencyDash health">
      <div className="healthLine healthIntro">
        <div>
          <h2>Account health</h2>
          <p>Saved records only · No provider requests</p>
        </div>
        <button
          ref={toolbar}
          className="btn"
          disabled={busy}
          onClick={() => {
            invalidate();
            reload((n) => n + 1);
          }}
        >
          <RefreshCw size={15} />
          {busy ? "Checking…" : "Check all accounts"}
        </button>
      </div>
      {status}
      {error && <p role="alert">{error}</p>}
      {snapshot && (
        <>
          <p className="healthStamp">
            Checked {time(snapshot.checkedAt)} · Last post import:{" "}
            {snapshot.postsSyncedAt ? time(snapshot.postsSyncedAt) : "unknown"}
          </p>
          {result && (
            <Outcomes
              result={result}
              rows={snapshot.rows}
              dismiss={() => patch({ result: null })}
              open={visit}
            />
          )}
          <GroupActions
            {...{ snapshot, busy, modal, match, verify, settings }}
          />
          <div
            className="healthFilters"
            role="group"
            aria-label="Primary health flag"
          >
            {Object.entries({ all: "All clients", ...categories }).map(
              ([key, label]) => (
                <button
                  key={key}
                  aria-pressed={filter === key}
                  onClick={() => patch({ filter: key })}
                >
                  <span>{label}</span>
                  <strong>
                    {key === "all"
                      ? snapshot.rows.length
                      : snapshot.rows.filter((r) => r.category === key).length}
                  </strong>
                </button>
              ),
            )}
          </div>
          <div className="healthLine">
            <label>
              <Search size={15} />
              <input
                type="search"
                placeholder="Find a client"
                aria-label="Find a client"
                value={query}
                onChange={(e) => patch({ query: e.target.value })}
              />
            </label>
            <p role="status">
              {amount(rows.length, "client")} · Grouped by first issue
            </p>
          </div>
          <div className="healthTable">
            {!rows.length && <p>No clients in this view.</p>}
            {rows.slice(0, limit).map((r) => {
              const hold = r.category === "matches";
              const link =
                r.category === "connections" &&
                !r.issues.includes("directory") &&
                !r.issues.includes("ownership");
              return (
                <article key={r.id}>
                  <div>
                    <button
                      className="healthClient"
                      title={"Open " + r.name + " calendar"}
                      data-health={r.id}
                      onClick={() => visit(r.id, "Calendar")}
                    >
                      {r.name}
                    </button>
                    <small className={"healthTag flag-" + r.category}>
                      {categories[r.category]}
                    </small>
                  </div>
                  <div>
                    <strong>{reasons(r)}</strong>
                    <Evidence row={r} />
                  </div>
                  <button
                    className="text"
                    data-match-client={
                      hold ? snapshot.ids?.get(r.id) : undefined
                    }
                    onClick={() =>
                      hold
                        ? !modal &&
                          snapshot.ids &&
                          match(snapshot.ids.get(r.id))
                        : visit(r.id, link ? "Social accounts" : "Calendar")
                    }
                  >
                    {hold
                      ? r.match === "pending"
                        ? "View saved match"
                        : "Review match"
                      : link
                        ? "View accounts"
                        : "Open calendar"}
                    <ArrowRight size={14} />
                  </button>
                </article>
              );
            })}
          </div>
          {rows.length > limit && (
            <button
              className="btn"
              onClick={() => patch({ limit: limit + 12 })}
            >
              Show more ({rows.length - limit} left)
            </button>
          )}
          <p>
            Counts reflect saved records, not live connectivity. A post absent
            from an import may still exist on the network. Media counts describe
            attachments, not whether the files load.
          </p>
        </>
      )}
    </div>
  );
}
