import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  Check,
  Copy,
  RefreshCw,
  Search,
} from "lucide-react";
import {
  dailyRows,
  dailyTotals,
  followTypes,
  followMatch,
  timeLeft,
  progressMatch,
  followRequest,
} from "./follow.js";
import "./daily-follow.css";

const path = "/api/agency/follow-up";
const filters = {
  remaining: "Remaining",
  ...Object.fromEntries(
    Object.entries(followTypes).map(([k, v]) => [k, v.label]),
  ),
  checked: "Checked",
};
const plural = (n, s) => n + " " + s + (n === 1 ? "" : "s");
const stamp = (ms) =>
  new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const actionKey = (r, t) => r.ref + ":" + t.kind;
function Queue({ data, view, update, select, reload, previous }) {
  const { query, filter, limit } = view;
  const rows = dailyRows(data.rows, query, filter);
  const totals = dailyTotals(data.rows);
  const list = useRef(null),
    focused = useRef(null);
  useEffect(() => {
    const removed =
      focused.current &&
      !focused.current.isConnected &&
      document.activeElement === document.body;
    if (!removed && (!view.last || focused.current)) return;
    const controls = [...list.current.querySelectorAll("button[data-work]")];
    const btn =
      controls.find((b) => b.dataset.work === view.last) ||
      controls[Math.min(view.position || 0, controls.length - 1)];
    if (btn) {
      btn.focus({ preventScroll: true });
      btn.scrollIntoView({ block: "nearest" });
    } else if (removed) list.current.focus();
  }, [data]);
  return (
    <>
      <div className="fuProgress">
        <div>
          <strong>
            {totals.checked} of {totals.tasks} tasks checked
          </strong>
          <small>
            {plural(totals.remaining, "client")} left ·{" "}
            {totals.clients - totals.remaining} fully checked ·{" "}
            {plural(totals.flagged, "approved post")} flagged
          </small>
        </div>
        <progress
          aria-label="Tasks checked today"
          max={totals.tasks || 1}
          value={totals.checked}
        />
      </div>
      <div className="prepSearch">
        <label className="search">
          <Search size={15} />
          <input
            type="search"
            aria-label="Search daily follow-up"
            placeholder="Find a client…"
            value={query}
            onChange={(e) =>
              update({ query: e.target.value, last: null, limit: 10 })
            }
          />
        </label>
        <button className="text" onClick={reload}>
          <RefreshCw size={13} />
          Refresh
        </button>
      </div>
      <div className="prepTabs" role="group" aria-label="Filter tasks">
        {Object.entries(filters).map(([k, label]) => (
          <button
            key={k}
            aria-pressed={filter === k}
            onClick={() => update({ filter: k, last: null, limit: 10 })}
          >
            {label} <b>{dailyTotals(dailyRows(data.rows, query, k)).tasks}</b>
          </button>
        ))}
      </div>
      <small role="status">
        {rows.length > limit
          ? "Showing " + limit + " of " + rows.length + " clients"
          : plural(rows.length, "client") + " shown"}{" "}
        · Saved records as of {stamp(data.checkedAt)} · Checks reset at each
        client’s midnight.
      </small>
      <div
        className="prepList fuList"
        ref={list}
        tabIndex={0}
        role="region"
        aria-label="Daily follow-up tasks"
      >
        {!rows.length && (
          <p>
            {query || filter !== "remaining"
              ? "No matching tasks. Try another filter."
              : totals.checked
                ? "All current tasks checked."
                : "No follow-up tasks right now."}
          </p>
        )}
        {rows.slice(0, limit).map((r) => (
          <div key={r.ref} className="fuClient">
            <strong>{r.name}</strong>
            {r.tasks.map((t) => (
              <button
                key={t.kind}
                data-work={actionKey(r, t)}
                onFocus={(e) => {
                  focused.current = e.currentTarget;
                }}
                aria-label={[
                  r.name,
                  followTypes[t.kind].label,
                  plural(t.count, "post"),
                  t.blocked ? "Check corrections" : followTypes[t.kind].action,
                ].join(" · ")}
                className="fuTask"
                onClick={(e) =>
                  select(
                    r,
                    t,
                    [
                      ...list.current.querySelectorAll("button[data-work]"),
                    ].indexOf(e.currentTarget),
                  )
                }
              >
                <span>
                  {t.checked && <Check size={13} />} {followTypes[t.kind].label}{" "}
                  · {plural(t.count, "post")}
                  {t.kind === "overdue" ? (
                    <small>
                      Oldest request:{" "}
                      {Math.floor((data.checkedAt - t.oldest) / 36e5)}h ago ·{" "}
                      {t.blocked
                        ? "Agency corrections needed"
                        : t.reviewer
                          ? "Reviewer link active"
                          : "No active reviewer link"}
                    </small>
                  ) : t.kind === "approved" ? (
                    <small>
                      {t.flagged
                        ? t.flagged + " flagged for attention"
                        : "Check before scheduling"}
                    </small>
                  ) : null}
                </span>
                <span>
                  {t.blocked ? "Check corrections" : followTypes[t.kind].action}{" "}
                  <ChevronRight size={14} />
                </span>
              </button>
            ))}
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
      {data.paused.length > 0 && (
        <details>
          <summary>
            {plural(data.paused.length, "paused client")} excluded from progress
          </summary>
          {data.paused.map((r) => (
            <small key={r.ref}>
              {r.name} · {r.reason}
            </small>
          ))}
        </details>
      )}
      <small>
        Progress covers the whole agency. Checked means reviewed by the team,
        not contacted or resolved.
      </small>
      {view.previous && (
        <button className="text fuBack" onClick={previous}>
          <ArrowLeft size={14} />
          Approval center
        </button>
      )}
    </>
  );
}
function Task({ detail, back, copy, navigate, mark, timing }) {
  const { name, day, zone, task, items, text } = detail;
  const { kind, checked, count } = task;
  return (
    <>
      <div>
        <button className="text fuBack" onClick={back}>
          <ArrowLeft size={14} />
          Daily queue
        </button>
        <h3>{name}</h3>
        <small>
          {followTypes[kind].label} · {plural(count, "post")} · {day} · {zone}
        </small>
      </div>
      {!!task.blocked && (
        <p role="alert">
          Reminder on hold. Agency corrections needed on{" "}
          {plural(task.blocked, "post")}. Check the full queue in Approvals
          before following up.
        </p>
      )}
      {text && (
        <div className="fuReminder">
          <strong>Reminder preview</strong>
          <p>{text}</p>
          <button className="btn" onClick={copy}>
            <Copy size={14} />
            Copy reminder text
          </button>
          <small>
            Text only. No link included.{" "}
            {task.reviewer
              ? "The active reviewer link opens the full queue: " +
                plural(task.waiting, "pending post") +
                "."
              : "No active reviewer link. Manage access separately in Approvals."}
          </small>
        </div>
      )}
      {kind === "changes" && (
        <p>
          Current requests only. Open the post in Approvals to make changes.
        </p>
      )}
      {kind === "approved" && (
        <p>
          {task.flagged} of {count} flagged. Check content, attachments and
          account access before scheduling in Approvals. Saved records only, not
          a live publishing check.
        </p>
      )}
      <ol
        className="prepList acSummary fuPosts"
        tabIndex={0}
        aria-label="Posts to check"
      >
        {items.map((item, i) => (
          <li key={i}>
            <small>
              {i + 1}.{" "}
              {item.when
                ? item.when.replace("T", " · ")
                : "No valid planned time"}
              {item.requested
                ? " · Requested " +
                  new Date(item.requested).toLocaleString([], {
                    timeZone: zone,
                  })
                : ""}
            </small>
            <p>{item.caption || "No caption saved"}</p>
            {item.needsUpdate && (
              <small className="acIssue">Needs agency correction</small>
            )}
            {kind === "changes" && (
              <div className="fuNote">
                <strong>Requested changes</strong>
                <p>{item.note || "No feedback note saved."}</p>
              </div>
            )}
            {kind === "approved" && (
              <small className={item.reasons.length ? "acIssue" : ""}>
                {item.reasons.join(" · ") || "Check before scheduling"}
              </small>
            )}
          </li>
        ))}
      </ol>
      <small>
        {checked
          ? "Checked today. Undo to return this task to the queue."
          : "Checking this task updates agency progress only. It doesn’t change posts or contact the client."}
      </small>
      <div className="prepFoot">
        {kind === "approved" && (
          <button className="btn timingEntry" onClick={timing}>
            Plan times
          </button>
        )}
        <button className="btn" onClick={navigate}>
          Open in Approvals <ChevronRight size={14} />
        </button>
        <button className="btn primary" onClick={mark}>
          {checked ? (
            "Undo check"
          ) : (
            <>
              <Check size={14} />
              Mark checked today
            </>
          )}
        </button>
      </div>
    </>
  );
}

export default function DailyFollowUp({
  timing,
  Modal,
  request,
  onRevoked,
  roster,
  resume,
  previous,
  open,
  close,
}) {
  const [view, setView] = useState({
    query: "",
    filter: "remaining",
    limit: 10,
    ...resume,
  });
  const update = (patch) => setView((v) => ({ ...v, ...patch }));
  const [data, list] = useState(null),
    [detail, inspect] = useState(null);
  const [busy, wait] = useState("Checking saved work…"),
    [message, tell] = useState(""),
    [error, fail] = useState(""),
    [hidden, hide] = useState(document.hidden);
  const [late, setLate] = useState(null),
    attempt = useRef(null);
  const run = useRef(0),
    body = useRef(null),
    saving = useRef(false),
    active = useRef(true),
    revoked = useRef(false);
  const valid = (n) => active.current && run.current === n && !document.hidden;
  function dismiss() {
    if (saving.current) return;
    ++run.current;
    close();
  }
  function begin(label) {
    wait(label);
    fail("");
    tell("");
    return ++run.current;
  }
  function read(url, body) {
    return followRequest(
      request,
      url,
      body,
      () => {
        revoked.current = true;
        ++run.current;
        onRevoked();
      },
      (input) => {
        if (active.current && !revoked.current && attempt.current === input)
          setLate(input);
      },
    );
  }
  async function load(note = "", warning = "") {
    const n = begin("Checking saved work…");
    list(null);
    inspect(null);
    const start = Date.now();
    try {
      const result = await read(path);
      if (!valid(n)) return;
      if (!Array.isArray(result.rows) || !Array.isArray(result.paused))
        throw Error();
      list({ ...result, start });
      tell(note);
      fail(warning);
    } catch {
      if (valid(n))
        fail(
          [
            warning,
            "Couldn’t refresh the queue. Check saved progress before trying again.",
          ]
            .filter(Boolean)
            .join(" "),
        );
    } finally {
      if (valid(n)) wait("");
    }
  }
  async function action(r, t, op) {
    if (document.hidden || saving.current) return;
    const n = begin("Checking this task…");
    let id = roster.find((c) => c.healthRef === r.ref)?.id,
      latest;
    try {
      if (op === "open" && !id) {
        latest = await read("/api/clients");
        if (!valid(n)) return;
        id = latest.clients.find((c) => c.healthRef === r.ref)?.id;
        if (!id) throw Error();
      }
      const result = await read(
        op === "open"
          ? "/api/client/" +
              encodeURIComponent(id) +
              "?follow=" +
              t.revision +
              "&kind=" +
              t.kind
          : path + "/" + r.ref + "/" + t.kind + "?revision=" + t.revision,
      );
      if (!valid(n)) return;
      if (!followMatch(r, t, result) || timeLeft(data, r.ref) <= 0)
        return load("", "Task changed. Review the refreshed queue.");
      if (op === "open") {
        if (result.client?.id !== id || result.client.calendarCheck)
          throw Error();
        open(
          result.client,
          "Approvals",
          t.blocked ? "In review" : followTypes[t.kind].filter,
          view,
          latest,
        );
        return;
      }
      if (op === "copy") {
        if (!r.text || r.text !== result.text || t.kind !== "overdue")
          throw Error();
        try {
          await navigator.clipboard.writeText(r.text);
          if (valid(n)) tell("Reminder text copied. Nothing sent.");
        } catch {
          if (valid(n))
            fail("Couldn’t copy. Select the preview text to copy manually.");
        }
      } else inspect(result);
    } catch (e) {
      if (valid(n))
        return load(
          "",
          e.status === 409
            ? "Task changed. Review the refreshed queue."
            : "Couldn’t verify this task. Check the refreshed queue.",
        );
    } finally {
      if (valid(n)) wait("");
    }
  }
  async function mark() {
    if (saving.current || document.hidden) return;
    if (timeLeft(data, detail.ref) <= 0)
      return load("", "Time window changed. Check this task again.");
    saving.current = true;
    const {
      ref,
      task: { kind, revision, checked },
    } = detail;
    const n = begin("Saving agency progress…");
    let warning = "";
    try {
      const input = { ref, kind, revision, checked: !checked };
      attempt.current = input;
      const result = await read(path, input);
      if (!progressMatch(input, result)) throw Error();
    } catch (e) {
      warning =
        e.status === 409
          ? "Task changed. Check current progress."
          : "Save not confirmed. Check progress or refresh again. No retry was made.";
    } finally {
      saving.current = false;
    }
    if (!active.current || revoked.current || document.hidden) return;
    if (!valid(n) || warning)
      return load(
        "",
        warning || "Check the refreshed progress. No save was retried.",
      );
    return load(checked ? "Check removed." : "Task checked. No message sent.");
  }
  useEffect(() => {
    active.current = true;
    function visibility() {
      ++run.current;
      hide(document.hidden);
      list(null);
      inspect(null);
      tell("");
      fail("");
      if (!document.hidden) {
        if (saving.current) wait("Checking progress…");
        else load();
      }
    }
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      active.current = false;
      ++run.current;
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  // Background reads should not steal search focus or dismiss a task
  // because a different workspace crossed a time boundary.
  async function recheck(note) {
    if (document.hidden || saving.current) return;
    const n = ++run.current,
      start = Date.now();
    try {
      const result = await read(path);
      if (!valid(n)) return;
      const next = { ...result, start };
      if (!Array.isArray(next.rows) || !Array.isArray(next.paused))
        throw Error();
      const stillCurrent =
        !detail ||
        next.rows.some(
          (r) =>
            r.ref === detail.ref &&
            r.tasks.some((t) => followMatch(r, t, detail)),
        );
      if (!stillCurrent) inspect(null);
      list(next);
      if (!stillCurrent || note) {
        fail("");
        tell(
          stillCurrent ? note : "This task changed. Check the refreshed queue.",
        );
      }
    } catch {
      if (valid(n)) {
        list(null);
        inspect(null);
        fail("Couldn’t verify the current queue. Refresh to continue.");
      }
    }
  }
  useEffect(() => {
    if (hidden || busy || !active.current || revoked.current) return;
    if (late) {
      setLate(null);
      if (attempt.current === late)
        recheck("Saved progress refreshed after a delayed reply.");
      return;
    }
    if (!data) return;
    const delay = timeLeft(data, detail?.ref),
      n = run.current;
    // The surrounding Dashboard only checks sign-in while this modal
    // is open. Another operator can undo checks without changing tabs.
    const refresh = () => {
      if (valid(n)) recheck("");
    };
    const timer = setTimeout(
      refresh,
      Math.max(500, Math.min(60000, delay + 25)),
    );
    window.addEventListener("focus", refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [late, data, detail, busy, hidden]);
  useEffect(() => {
    if (
      hidden ||
      busy ||
      !body.current ||
      body.current.contains(document.activeElement)
    )
      return;
    body.current.focus({ preventScroll: true });
    body.current.closest(".modal").scrollTop = 0;
  }, [detail, busy, hidden]);
  return (
    <Modal wide title="Daily follow-up" close={dismiss} locked={saving.current}>
      <div
        className="prepBody approvalCenter dailyFollow"
        tabIndex={-1}
        ref={body}
      >
        {hidden ? (
          <p>Follow-up details hidden. Return to check access.</p>
        ) : busy ? (
          <p role="status">{busy}</p>
        ) : (
          <>
            {message && <p role="status">{message}</p>}
            {error && <p role="alert">{error}</p>}
            {detail ? (
              <Task
                detail={detail}
                back={() => load()}
                copy={() => action(detail, detail.task, "copy")}
                navigate={() => action(detail, detail.task, "open")}
                timing={() => timing(view, detail.ref)}
                mark={mark}
              />
            ) : data ? (
              <Queue
                {...{ data, view, update, previous }}
                reload={() => load()}
                select={(r, t, position) => {
                  update({ last: actionKey(r, t), position });
                  action(r, t, "inspect");
                }}
              />
            ) : (
              <button className="btn" onClick={() => load()}>
                Retry refresh
              </button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
