import React, { useState, useEffect, useRef } from "react";
import { Search, ChevronRight, ArrowLeft, RefreshCw } from "lucide-react";
import {
  approvalFilters,
  approvalAction,
  approvalRows,
  approvalLine,
  approvalSelection,
  reviewMatches,
  recordReview,
} from "./approval-queue.js";
import "./approval-center.css";
import DailyFollowUp from "./DailyFollowUp.jsx";
import SchedulingCenter from "./SchedulingCenter.jsx";
import ExecutionCenter from "./ExecutionCenter.jsx";
import { Photo, usePhotos } from "./ReviewPhotos.jsx";

async function bounded(task) {
  let timer;
  try {
    return await Promise.race([
      task,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), 15000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
const path = "/api/agency/approval-center";
const count = (n, label) => n + " " + label + (n === 1 ? "" : "s");
const moment = (stamp) =>
  new Date(stamp).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const slot = (item) => (item.when ? item.when.replace("T", " · ") : "No date");
const keyList = (items) => items.map((i) => i.key);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function Portfolio({
  data,
  view,
  update,
  inspect,
  navigate,
  reload,
  daily,
  timing,
}) {
  const { query, filter, limit } = view;
  const rows = approvalRows(data.rows, query, filter);
  const list = useRef(null);
  useEffect(() => {
    const controls = [...list.current.querySelectorAll("button[data-return]")];
    const previous =
      view.last &&
      (controls.find((b) => b.dataset.return === view.last) || controls[0]);
    if (previous) {
      previous.focus({ preventScroll: true });
      previous.scrollIntoView({ block: "nearest" });
    }
  }, []);
  return (
    <>
      <div className="prepSearch">
        <label className="search">
          <Search size={15} />
          <input
            aria-label="Find client"
            placeholder="Find client…"
            value={query}
            onChange={(e) => update({ query: e.target.value, limit: 10 })}
          />
        </label>
        <button className="btn timingEntry" onClick={() => timing(view)}>
          Scheduling center
        </button>
        <button className="btn dailyEntry" onClick={() => daily(view)}>
          Daily follow-up
        </button>
        <button className="text" onClick={reload}>
          <RefreshCw size={13} />
          Refresh
        </button>
      </div>
      <div className="prepTabs" role="group" aria-label="Filter clients">
        {Object.entries(approvalFilters).map(([k, title]) => (
          <button
            key={k}
            aria-pressed={filter === k}
            onClick={() => update({ filter: k, limit: 10 })}
          >
            {title} <b>{approvalRows(data.rows, query, k).length}</b>
          </button>
        ))}
      </div>
      <small role="status">
        {count(rows.length, "client")} · Saved records as of{" "}
        {moment(data.checkedAt)} · Oldest follow-ups first
      </small>
      <div
        className="prepList acList"
        ref={list}
        key={filter}
        role="region"
        tabIndex={0}
        aria-label="Approval work by client"
      >
        {!rows.length && <p>No matching clients. Try another filter.</p>}
        {rows.slice(0, limit).map((r) => (
          <div key={r.ref} className="prepRow">
            <span>
              <strong>{r.name}</strong>
              {approvalLine(r).map((s) => (
                <small key={s}>{s}</small>
              ))}
            </span>
            {!r.paused && (
              <div className="acActions">
                {!!r.drafts && (
                  <button
                    className="text"
                    data-return={r.ref}
                    onClick={() => inspect(r)}
                  >
                    Prepare review <ChevronRight size={13} />
                  </button>
                )}
                {!!(r.changes || r.waiting || r.approved) && (
                  <button
                    className="text"
                    data-return={r.ref}
                    onClick={() =>
                      navigate(r, "Approvals", approvalAction(r, filter)[1])
                    }
                  >
                    {approvalAction(r, filter)[0]}
                  </button>
                )}
                {!!r.approved && filter === "approved" && (
                  <button
                    className="text"
                    data-return={r.ref}
                    onClick={() => timing({ ...view, last: r.ref }, r.ref)}
                  >
                    Plan times <ChevronRight size={13} />
                  </button>
                )}
                {!!r.imported && !r.drafts && (
                  <button
                    className="text"
                    data-return={r.ref}
                    onClick={() => navigate(r, "All posts", "Draft")}
                  >
                    Open drafts
                  </button>
                )}
              </div>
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
        Prepare local drafts for one client at a time. Text-only drafts may need
        media before publishing. Follow-up opens Approvals and sends nothing.
      </p>
    </>
  );
}

function Chooser({ detail, selection, change, back, preview, navigate }) {
  const { items, choices, zone, row } = detail;
  const { month, posts, fill } = selection;
  const months = [
    ...new Set(items.map((i) => i.when.slice(0, 7) || "Undated")),
  ];
  const show = items.filter(
    (i) => !month || (i.when.slice(0, 7) || "Undated") === month,
  );
  const canPick = show.filter((i) => !i.reasons.length);
  const { unassigned, valid } = approvalSelection(items, selection);
  function pick(next) {
    change({
      ...selection,
      posts: next,
      fill: items.some((i) => next.includes(i.key) && i.needs) ? fill : [],
    });
  }
  const toggle = (keys, key) =>
    keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key];
  return (
    <>
      <div className="prepIntro">
        <div>
          <h3>{row.name}</h3>
          <small>
            {count(items.length, "local draft")} · {zone}
          </small>
        </div>
        <label>
          Month
          <select
            value={month}
            onChange={(e) =>
              change({ month: e.target.value, posts: [], fill: [] })
            }
          >
            <option value="">All months</option>
            {months.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="acSelect">
        <button
          className="text"
          disabled={!canPick.length}
          onClick={() => pick(keyList(canPick.slice(0, 12)))}
        >
          Select {canPick.length > 12 ? "first " : ""}
          {Math.min(12, canPick.length)} eligible
        </button>
        <button
          className="text"
          disabled={!posts.length}
          onClick={() => pick([])}
        >
          Clear
        </button>
        <button
          className="text"
          onClick={() => navigate(row, "All posts", "Draft")}
        >
          Edit drafts
        </button>
      </div>
      <div
        className="prepList acList"
        key={month}
        role="region"
        aria-label="Local drafts"
        tabIndex={0}
      >
        {show.map((i) => (
          <label className="prepRow" key={i.key}>
            <input
              type="checkbox"
              checked={posts.includes(i.key)}
              disabled={
                !!i.reasons.length ||
                (!posts.includes(i.key) && posts.length >= 12)
              }
              onChange={() => pick(toggle(posts, i.key))}
            />
            <span>
              <small>
                {slot(i)} ·{" "}
                {i.photos === null
                  ? "Check media"
                  : i.photos
                    ? count(i.photos, "attachment")
                    : "Text only"}
              </small>
              <span className="acCopy">{i.caption || "Empty caption"}</span>
              <small className={i.reasons.length ? "acIssue" : ""}>
                {i.reasons.length
                  ? i.reasons.join(" · ")
                  : i.needs
                    ? "Needs destinations"
                    : i.channels.join(", ")}
              </small>
            </span>
          </label>
        ))}
      </div>
      {unassigned > 0 && (
        <fieldset className="acFill">
          <legend>
            Choose destinations for {count(unassigned, "unassigned draft")}
          </legend>
          <small>
            Existing assignments won’t change. Choose up to 12 saved connected
            accounts.
          </small>
          <div>
            {choices.map((a) => (
              <label key={a.key}>
                <input
                  type="checkbox"
                  checked={fill.includes(a.key)}
                  disabled={!fill.includes(a.key) && fill.length >= 12}
                  onChange={() =>
                    change({ ...selection, fill: toggle(fill, a.key) })
                  }
                />
                {a.label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="prepFoot">
        <button className="btn" onClick={back}>
          <ArrowLeft size={14} /> Clients
        </button>
        <small role="status">{posts.length} / 12 selected</small>
        <button className="btn primary" disabled={!valid} onClick={preview}>
          Preview review
        </button>
      </div>
    </>
  );
}

function Confirm({ batch, back, submit, onRevoked }) {
  const { items, access, queue, name, zone } = batch.summary;
  const [images, retry] = usePhotos(items, onRevoked);
  const [loaded, mark] = useState(new Set());
  const photos = items.reduce((n, i) => n + i.media.length, 0);
  const [expired, expire] = useState(batch.expires <= Date.now());
  useEffect(() => {
    const t = setTimeout(
      () => expire(true),
      Math.max(0, batch.expires - Date.now()),
    );
    return () => clearTimeout(t);
  }, [batch]);
  return (
    <>
      <div>
        <h3>{name}</h3>
        <p>
          {items.length} new + {queue.length} already in review ={" "}
          {queue.length + items.length} posts in this client’s review queue.
        </p>
      </div>
      <div className="prepNotes">
        <strong>
          {access.reviewer
            ? "Anyone with the active reviewer link will immediately have access to these posts and their attachments."
            : "No active reviewer link. A future reviewer link will show the entire pending queue."}
        </strong>
        {access.reviewer && (
          <p>Reviewer access through {moment(access.reviewer)}.</p>
        )}
        <p>
          {access.editor
            ? "An editor link is active through " +
              moment(access.editor) +
              " and already includes drafts."
            : "No active editor link."}
        </p>
      </div>
      <ol
        className="prepList acList acSummary"
        tabIndex={0}
        aria-label="Check review batch"
      >
        {items.map((i, j) => (
          <li key={i.key}>
            <small>
              {j + 1}. {slot(i)} · {zone} · {i.needs ? "Assign: " : "Keep: "}
              {i.channels.join(", ")}
            </small>
            <p className="acCopy">{i.caption}</p>
            {i.media.length ? (
              <div className="acPhotos">
                {i.media.map((src, k) => (
                  <Photo
                    key={k}
                    src={src}
                    alt={"Draft " + (j + 1) + ", photo " + (k + 1)}
                    images={images}
                    retry={retry}
                    mark={(success) =>
                      mark((old) => {
                        const next = new Set(old),
                          key = j + ":" + k;
                        if (success) next.add(key);
                        else next.delete(key);
                        return next;
                      })
                    }
                  />
                ))}
              </div>
            ) : (
              <small>Text only · Check media needs before scheduling.</small>
            )}
          </li>
        ))}
        {!!queue.length && (
          <li>
            <details>
              <summary>Already in review ({queue.length}) · unchanged</summary>
              {queue.map((p, i) => (
                <p key={i}>
                  {p.caption} · {count(p.photos, "attachment")}
                </p>
              ))}
            </details>
          </li>
        )}
      </ol>
      <p>
        No message, link, approval or schedule will be created.{" "}
        {expired
          ? "Preview expired. Go back and refresh."
          : photos > loaded.size
            ? "Check all photos before continuing."
            : "Confirm by " + moment(batch.expires) + "."}
      </p>
      <div className="prepFoot">
        <button className="btn" onClick={back}>
          Back to drafts
        </button>
        <button
          className="btn primary"
          onClick={submit}
          disabled={expired || photos !== loaded.size}
        >
          Move {items.length} into review
        </button>
      </div>
    </>
  );
}

const empty = () => ({ month: "", posts: [], fill: [] });
export default function ApprovalCenter(props) {
  const [mode, switchTo] = useState(props.resume);
  const timing = (previous, target) =>
    switchTo({ timing: true, previous, target });
  if (mode?.execution)
    return (
      <ExecutionCenter
        {...props}
        resume={mode}
        previous={() => switchTo(mode.previous)}
        plan={(view, ref, spot) =>
          switchTo({ ...mode.previous, target: ref, spot, workReturn: view })
        }
      />
    );
  if (mode?.timing)
    return (
      <SchedulingCenter
        {...props}
        work={(view) =>
          switchTo(
            view.workReturn && view.query === view.workReturn.previous.query
              ? view.workReturn
              : {
                  execution: true,
                  timing: true,
                  query: view.query || "",
                  previous: {
                    ...view,
                    target: null,
                    spot: null,
                    workReturn: null,
                  },
                },
          )
        }
        resume={mode}
        previous={() => switchTo(mode.previous)}
      />
    );
  return mode?.daily ? (
    <DailyFollowUp
      timing={timing}
      {...props}
      resume={mode}
      previous={() => switchTo(mode.previous)}
    />
  ) : (
    <ApprovalPortfolio
      timing={timing}
      {...props}
      resume={mode}
      daily={(previous) => switchTo({ daily: true, previous })}
    />
  );
}
function ApprovalPortfolio({
  timing,
  daily,
  Modal,
  request,
  refresh,
  onRevoked,
  roster,
  resume,
  open,
  close,
}) {
  const [view, options] = useState(
    resume || { filter: "all", query: "", limit: 10 },
  );
  const update = (patch) => options((v) => ({ ...v, ...patch }));
  const [data, list] = useState(),
    [detail, inspect] = useState(),
    [batch, preview] = useState(),
    [result, finish] = useState();
  const [selection, change] = useState(empty);
  const [hidden, hide] = useState(document.hidden),
    [busy, wait] = useState("Checking saved records…"),
    [error, fail] = useState("");
  const [locked, lock] = useState(false);
  const run = useRef(0),
    writing = useRef(false),
    attempt = useRef(null),
    body = useRef(null);
  const mounted = useRef(true);
  const valid = (n) => mounted.current && run.current === n && !document.hidden;
  function denied(e) {
    if (e.status !== 401 && e.status !== 403) return false;
    onRevoked();
    return true;
  }
  function dismiss() {
    if (writing.current || locked) return;
    ++run.current;
    close();
  }
  function clear() {
    list(null);
    inspect(null);
    preview(null);
    change(empty());
    finish(null);
    fail("");
  }
  async function load(message = "") {
    const n = ++run.current;
    clear();
    wait("Checking saved records…");
    try {
      const fresh = await request(path);
      if (!valid(n)) return;
      list(fresh);
      attempt.current = null;
      fail(message);
    } catch (e) {
      if (!denied(e) && valid(n)) {
        if (attempt.current) return reconcile();
        fail("Couldn’t load the approval center.");
      }
    } finally {
      if (valid(n)) wait("");
    }
  }
  async function read(url, label, accept) {
    const n = ++run.current;
    fail("");
    wait(label);
    try {
      const fresh = await request(url);
      if (valid(n)) accept(fresh);
    } catch (e) {
      if (denied(e) || !valid(n)) return;
      if (e.status === 409)
        return load("Saved details changed. Check this client again.");
      fail("Couldn’t check saved details. Please try again.");
    } finally {
      if (valid(n)) wait("");
    }
  }
  function choose(r) {
    update({ last: r.ref });
    read(
      path + "/" + r.ref + "?context=" + r.context,
      "Checking local drafts…",
      (x) => {
        if (x.row.context !== r.context || x.row.ref !== r.ref) throw Error();
        change(empty());
        inspect(x);
      },
    );
  }
  function prepare() {
    const { ref, context } = detail.row;
    const { posts, fill } = selection;
    if (!approvalSelection(detail.items, selection).valid) return;
    read(
      path +
        "/" +
        ref +
        "/preview?context=" +
        context +
        "&posts=" +
        posts.join(",") +
        "&fill=" +
        fill.join(","),
      "Checking this batch…",
      (x) => {
        if (
          x.ref !== ref ||
          x.context !== context ||
          !same(x.posts, posts) ||
          !same(x.fill, fill) ||
          !same(keyList(x.summary.items), posts) ||
          x.summary.name !== detail.row.name
        )
          throw Error();
        preview(x);
      },
    );
  }
  function navigate(row, page, filter) {
    const id = roster.find((r) => r.healthRef === row.ref)?.id;
    if (!id) return load("Workspace changed. Check the dashboard.");
    read(
      "/api/client/" + encodeURIComponent(id) + "?approval=" + row.context,
      "Checking workspace…",
      (x) => {
        if (
          x.row.ref !== row.ref ||
          x.row.context !== row.context ||
          x.client.id !== id ||
          x.client.calendarCheck
        )
          throw Error();
        open(x.client, page, filter, { ...view, last: row.ref });
      },
    );
  }
  async function reconcile(reply) {
    if (!mounted.current || !attempt.current) return;
    const n = ++run.current,
      record = attempt.current;
    lock(true);
    clear();
    wait("Checking the review queue…");
    let verified = reviewMatches(record, reply);
    if (verified) record.confirmed = true;
    if (!valid(n)) return;
    if (!verified) {
      try {
        let waiting = true;
        const receipt = await bounded(
          request(path + "/receipt/" + record.operation)
            .then((value) => {
              if (
                recordReview(record, attempt.current, value, {
                  waiting,
                  current: valid(n),
                  hidden: document.hidden,
                })
              )
                reconcile(value);
              return value;
            })
            .catch((e) => {
              denied(e);
              return null;
            }),
        );
        waiting = false;
        verified = reviewMatches(record, receipt);
        if (verified) record.confirmed = true;
      } catch (e) {
        if (denied(e)) return;
      }
    }
    if (!valid(n)) return;
    let live = true;
    const refreshed = await bounded(refresh(() => live && valid(n)));
    live = false;
    if (!valid(n)) return;
    finish({
      confirmed: record.confirmed,
      verified,
      count: record.count,
      refreshed,
    });
    lock(!refreshed);
    wait("");
  }
  async function submit() {
    if (!batch || writing.current || attempt.current || document.hidden) return;
    if (batch.expires <= Date.now())
      return load("Preview expired. Check this client again.");
    const { summary, ...proof } = batch;
    attempt.current = {
      ref: proof.ref,
      operation: proof.operation,
      revision: proof.revision,
      count: proof.posts.length,
    };
    writing.current = true;
    lock(true);
    wait("Moving drafts into review…");
    const record = attempt.current;
    const write = request(path, { ...proof, confirm: true })
      .then((reply) => {
        if (
          recordReview(record, attempt.current, reply, {
            waiting: writing.current,
            current: true,
            hidden: document.hidden,
          })
        )
          reconcile(reply);
        return reply;
      })
      .catch((e) => {
        if (denied(e)) record.denied = true;
      });
    // A slow request may still commit; never start another write.
    const reply = await bounded(write);
    writing.current = false;
    if (!record.denied && attempt.current === record) reconcile(reply);
  }
  useEffect(() => {
    mounted.current = true;
    const visibility = () => {
      ++run.current;
      hide(document.hidden);
      if (document.hidden) {
        clear();
        return;
      }
      if (!writing.current) {
        if (attempt.current) reconcile();
        else load();
      }
    };
    if (!document.hidden) load();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      mounted.current = false;
      ++run.current;
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    if (hidden || busy) return;
    const dialog = body.current?.closest(".modal");
    if (dialog && !body.current.contains(document.activeElement))
      dialog.scrollTop = 0;
    if (!body.current?.contains(document.activeElement))
      body.current?.focus({ preventScroll: true });
  }, [hidden, busy, detail, batch, result]);
  return (
    <Modal wide title="Approval center" close={dismiss} locked={locked}>
      <div className="prepBody approvalCenter" ref={body} tabIndex={-1}>
        {hidden ? (
          <p role="status">Approval details hidden. Return to check access.</p>
        ) : busy ? (
          <p role="status">{busy}</p>
        ) : (
          <>
            {error && <p role="alert">{error}</p>}
            {result ? (
              <>
                <div role="status">
                  <h3>
                    {result.confirmed
                      ? count(result.count, "draft") + " moved into review"
                      : "Move not confirmed"}
                  </h3>
                  <p>
                    {result.confirmed
                      ? "The drafts entered review. No message was sent and nothing was scheduled."
                      : "Check saved status or inspect the current queue before starting again. The move was not retried."}
                  </p>
                </div>
                {!result.refreshed && (
                  <p role="alert">
                    Couldn’t refresh the workspace. Retry the status check.
                  </p>
                )}
                {result.confirmed && !result.verified && (
                  <p>Confirmed earlier. The receipt could not be rechecked.</p>
                )}
                <div className="prepFoot">
                  {(!result.verified || !result.refreshed) && (
                    <button className="btn" onClick={() => reconcile()}>
                      Check saved status
                    </button>
                  )}
                  {result.refreshed && (
                    <button className="btn primary" onClick={() => load()}>
                      {result.confirmed
                        ? "Back to clients"
                        : "Leave status check"}
                    </button>
                  )}
                </div>
              </>
            ) : batch ? (
              <Confirm
                batch={batch}
                onRevoked={onRevoked}
                back={() => preview(null)}
                submit={submit}
              />
            ) : detail ? (
              <Chooser
                {...{ detail, selection, change, navigate }}
                back={() => load()}
                preview={prepare}
              />
            ) : data ? (
              <Portfolio
                {...{ data, view, update, navigate, daily, timing }}
                inspect={choose}
                reload={() => load()}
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
