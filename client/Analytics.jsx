import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DateTime } from "luxon";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
  RefreshCw,
  Search,
} from "lucide-react";
import { monthName, portfolio, reportRows, validMonth } from "./analytics.js";
import AudienceReadiness from "./AudienceReadiness.jsx";
import {
  exceptionGroups,
  exceptionQueue,
  issueInfo,
} from "./report-exceptions.js";
import { syncLabel } from "./report-file.js";
import { needsReview, reviewLabels, reviewPreview } from "./report-cycle.js";

const signed = (n) => (n > 0 ? "+" + n : String(n));
const lastMonth = () =>
  DateTime.local().minus({ months: 1 }).toFormat("yyyy-MM");

export default function Analytics(props) {
  const [period, setPeriod] = useState(props.resume?.period || "latest");
  const [selection, select] = useState(null);
  const id = selection?.id ?? null;
  const month = selection?.month || period;
  const run = selection?.run;
  const position = selection?.index || 0;
  const [view, setView] = useState(
    props.resume?.view || {
      group: "",
      query: "",
      sort: "priority",
      filter: "all",
      limit: 25,
    },
  );
  const [audience, showAudience] = useState(false);
  const trigger = useRef(null);
  const restore = useRef(false);
  const allowAudience =
    !!props.followException && !props.offline && !props.readOnly;
  useLayoutEffect(() => {
    if (!audience && restore.current) {
      restore.current = false;
      trigger.current?.focus();
    }
  }, [audience]);
  const origin = useRef(props.resume?.id);
  const returnButton = useRef(null);
  useEffect(() => {
    if (id !== null) returnButton.current?.focus();
  }, [id, month]);
  function pick(next) {
    if ((next !== "latest" && !validMonth(next)) || next === month) return;
    props.cancelNavigation();
    setPeriod(next);
    select(id && next !== "latest" ? { id, month: next } : null);
    setView((v) => ({ ...v, filter: "all", group: "", limit: 25 }));
  }
  function shift(n) {
    return DateTime.fromISO(
      (month === "latest" ? lastMonth() : month) + "-01",
      { zone: "utc" },
    )
      .plus({ months: n })
      .toFormat("yyyy-MM");
  }
  function open(next, run, index = 0) {
    props.cancelNavigation();
    origin.current = next ? null : id;
    select(next ? { id: next.id, month: next.review.month, run, index } : null);
    window.scrollTo(0, 0);
  }
  const advance = run ? () => open(run[position + 1], run, position + 1) : null;
  if (audience && allowAudience)
    return (
      <AudienceReadiness
        request={props.request}
        onRevoked={props.onRevoked}
        back={() => {
          restore.current = true;
          showAudience(false);
          window.scrollTo(0, 0);
        }}
      />
    );
  return (
    <div className="analytics">
      <div className="reportBar" inert={props.savingReport}>
        {id === null ? (
          <h2>Monthly reports</h2>
        ) : (
          <button
            ref={returnButton}
            type="button"
            className="btn"
            onClick={() => open(null)}
          >
            <ArrowLeft /> All reports
          </button>
        )}
        {run ? (
          <strong className="runProgress" role="status">
            {monthName(month)} · Report {position + 1} of {run.length}
          </strong>
        ) : (
          <div className="reportPicker">
            {id === null && allowAudience && (
              <button
                ref={trigger}
                className="btn"
                onClick={() => {
                  props.cancelNavigation();
                  showAudience(true);
                  window.scrollTo(0, 0);
                }}
              >
                Audience readiness
              </button>
            )}
            {id === null && (
              <button
                className="btn"
                aria-pressed={period === "latest"}
                onClick={() => pick("latest")}
              >
                Latest closed
              </button>
            )}
            {month === "latest" ? (
              <button className="btn" onClick={() => pick(lastMonth())}>
                <CalendarDays />
                Choose month
              </button>
            ) : (
              <div className="reportMonth">
                <button
                  className="icon"
                  aria-label="Previous month"
                  disabled={!validMonth(shift(-1))}
                  onClick={() => pick(shift(-1))}
                >
                  <ChevronLeft />
                </button>
                <input
                  aria-label="Report month"
                  type="month"
                  min="1900-01"
                  max="2199-12"
                  value={month}
                  onChange={(e) => pick(e.target.value)}
                />
                <button
                  className="icon"
                  aria-label="Next month"
                  disabled={!validMonth(shift(1))}
                  onClick={() => pick(shift(1))}
                >
                  <ChevronRight />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <Results
        key={JSON.stringify([month, id, props.matchVersion])}
        {...props}
        last={!!run && position + 1 === run.length}
        {...{ month, id, open, view, setView, origin, advance }}
      />
    </div>
  );
}

function Results({
  followException,
  request,
  cancelNavigation,
  setSavingReport,
  onRevoked,
  offline,
  advance,
  last,
  readOnly,
  change,
  month,
  id,
  open,
  view,
  setView,
  origin,
}) {
  const [data, setData] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);
  const [ready, setReady] = useState(false);
  const frame = useRef(null),
    pending = useRef(false),
    active = useRef(false);
  const url =
    "/api/agency/analytics/" +
    month +
    (id === null ? "" : "?client=" + encodeURIComponent(id));
  const approved = data?.review?.state === "approved";
  const markup = data?.preview || "";
  const [acknowledge, setAcknowledge] = useState(false);
  const invalidated = useRef(false);
  const decisionUrl =
    "/api/agency/reports/" + month + "/" + encodeURIComponent(id);
  const valid = (fresh) =>
    fresh?.month === month &&
    (id === null
      ? Array.isArray(fresh.rows)
      : fresh.report?.id === id &&
        fresh.review?.month === month &&
        !!fresh.preview);
  async function refresh(action) {
    if (pending.current) {
      if (!action) invalidated.current = true;
      return;
    }
    const saving = action === "approve" || action === "reopen";
    if (action || id === null) cancelNavigation();
    if (saving) setSavingReport(true);
    pending.current = true;
    invalidated.current = false;
    setBusy(true);
    try {
      const exporting = action === "print" || action === "download";
      const result = action
        ? await request(decisionUrl, {
            action: exporting ? "export" : action,
            revision: data.review.revision,
          })
        : await request(url);
      if (!active.current) return;
      if (invalidated.current || document.hidden) {
        if (exporting)
          setMessage(
            "Export paused while the view changed. Check the report before trying again.",
          );
        return;
      }
      if (exporting) {
        if (
          !approved ||
          result.id !== id ||
          result.month !== month ||
          result.revision !== data.review.revision ||
          typeof result.document !== "string" ||
          reviewPreview(result.document, true) !== data.preview
        )
          throw Error(
            "This export no longer matches the approved preview. Refresh and review it again.",
          );
        if (action === "print") {
          const node = frame.current;
          if (
            !node ||
            node.srcdoc !== markup ||
            !node.contentDocument.querySelector("main")
          )
            throw Error("Wait for the preview to load.");
          const body = node.contentDocument.body;
          body.classList.add("reportReleased");
          try {
            node.contentWindow.print();
          } finally {
            body.classList.remove("reportReleased");
          }
        } else {
          const link = document.createElement("a");
          link.href = URL.createObjectURL(
            new Blob([result.document], { type: "text/html;charset=utf-8" }),
          );
          link.download =
            (data.report.label
              .normalize("NFKD")
              .replace(/\p{M}/gu, "")
              .replace(/[^\p{L}\p{N}]+/gu, "-")
              .replace(/^-|-$/g, "")
              .slice(-80) || "Client") +
            "-" +
            month +
            "-report.html";
          document.body.append(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        }
        return;
      }
      if (!valid(result))
        throw Error("Report does not match this selection. Refresh to retry.");
      const changed =
        data?.report &&
        (result.preview !== data.preview ||
          data.review.revision !== result.review.revision);
      if (changed) setReady(false);
      if (action) setAcknowledge(false);
      else if (changed) setAcknowledge(true);
      setData(result);
      setMessage(
        action === "approve"
          ? "Approved for individual export. Nothing sent."
          : action === "reopen"
            ? "Approval removed. Review this draft again."
            : changed
              ? "The report or its review status changed. Check this preview again."
              : "",
      );
      if (action === "approve" && result.review.state === "approved")
        advance?.();
    } catch (e) {
      if (e.status === 401 || e.status === 403) return onRevoked();
      if (!active.current) return;
      setReady(false);
      setData(null);
      setMessage(e.message);
    } finally {
      if (saving) setSavingReport(false);
      pending.current = false;
      if (active.current) {
        setBusy(false);
        if (invalidated.current && !document.hidden)
          queueMicrotask(() => {
            if (active.current) latest.current();
          });
      }
    }
  }
  const latest = useRef();
  latest.current = refresh;
  useLayoutEffect(() => {
    active.current = true;
    latest.current();
    if (offline)
      return () => {
        active.current = false;
      };
    const check = () => {
      if (document.hidden) cancelNavigation();
      if (pending.current) invalidated.current = true;
      else if (!document.hidden) latest.current();
    };
    const timer = setInterval(check, 60000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      active.current = false;
      clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [offline]);
  useEffect(() => {
    const node = frame.current;
    if (!node || !markup) return;
    let observer;
    const loaded = () => {
      observer?.disconnect();
      const body = node.contentDocument?.body;
      if (!body?.querySelector("main") || node.srcdoc !== markup) return;
      observer = new ResizeObserver(() => {
        node.style.height =
          Math.ceil(body.getBoundingClientRect().height) + "px";
      });
      observer.observe(body);
      setReady(true);
    };
    node.addEventListener("load", loaded);
    if (node.contentDocument?.querySelector("main")) loaded();
    return () => {
      node.removeEventListener("load", loaded);
      observer?.disconnect();
    };
  }, [markup, data?.review?.revision]);
  if (!data)
    return (
      <div role="status" className="reportEmpty">
        {busy ? "Loading saved activity…" : message}
        {!busy && (
          <>
            <button className="btn" onClick={() => refresh()}>
              Reload report
            </button>
            {advance && (
              <button className="btn" onClick={advance}>
                {last ? "Finish review" : "Skip"}
              </button>
            )}
          </>
        )}
      </div>
    );
  if (data.report)
    return (
      <>
        <div className="reportDecision">
          <div>
            <strong>{data.report.label}</strong>
            <p role="status">
              {monthName(data.month)} · {reviewLabels[data.review.state]}
              {approved && " · " + syncLabel(data.review.approvedAt)}
            </p>
          </div>
          <div className="reviewButtons">
            {advance && (
              <button className="btn" disabled={busy} onClick={advance}>
                {last ? "Finish review" : approved ? "Next" : "Skip"}
              </button>
            )}
            {acknowledge && (
              <button
                className="btn"
                disabled={busy || !ready}
                onClick={() => {
                  setAcknowledge(false);
                  setMessage("");
                }}
              >
                I reviewed the update
              </button>
            )}
            {!readOnly && approved && !acknowledge && (
              <button
                className="btn"
                disabled={busy}
                onClick={() => refresh("reopen")}
              >
                Reopen draft
              </button>
            )}
            {!readOnly && !acknowledge && needsReview(data) && (
              <button
                className="btn primary"
                disabled={!ready || busy}
                onClick={() => refresh("approve")}
              >
                <Check />
                {advance
                  ? last
                    ? "Approve & finish"
                    : "Approve & next"
                  : "Approve report"}
              </button>
            )}
          </div>
        </div>
        <div className="reportActions">
          <button
            className="btn"
            disabled={busy}
            onClick={() => change(id, false, "Calendar", "", "", month + "-01")}
          >
            <CalendarDays />
            Open calendar
          </button>
          <button
            className="btn"
            disabled={acknowledge || readOnly || !approved || busy || !ready}
            onClick={() => refresh("download")}
          >
            <Download />
            Save HTML
          </button>
          <button
            className="btn primary"
            disabled={acknowledge || readOnly || !approved || busy || !ready}
            onClick={() => refresh("print")}
          >
            <Printer />
            Print / Save PDF
          </button>
        </div>
        <p className="reportNote" role="status">
          {offline ? "Offline copy · Approval lasts only in this tab. " : ""}
          {acknowledge
            ? "The saved report changed. Review the updated preview before continuing."
            : message ||
              (readOnly
                ? "Read-only. Use a writable agency workspace to approve and export."
                : data.review.reason
                  ? data.review.reason + ". Resolve this before approval."
                  : approved
                    ? "Only this report will be exported. Nothing is sent."
                    : "Check this report before approving it for export. Nothing is sent.")}
        </p>
        <div className="reportPreview">
          <iframe
            key={JSON.stringify([markup, data.review.revision])}
            ref={frame}
            sandbox="allow-same-origin allow-modals"
            title={data.report.label + " publishing report"}
            srcDoc={markup}
          />
        </div>
      </>
    );
  return (
    <Overview
      {...{
        data,
        view,
        setView,
        open,
        origin,
        followException,
        cancelNavigation,
        refresh,
        busy,
        readOnly,
        offline,
      }}
    >
      <span>
        {offline ? "Offline copy · " : ""}Post import or sync:{" "}
        {syncLabel(data.postsSyncedAt)}
      </span>
      <button className="btn" disabled={busy} onClick={() => refresh()}>
        <RefreshCw />
        Refresh
      </button>
    </Overview>
  );
}

function ExceptionRow({ row, open, inspect, waiting, busy, focus }) {
  const { review } = row;
  const info = issueInfo(review.code);
  const action =
    inspect &&
    review.check &&
    { dates: "Check dates", settings: "Sync settings", match: "Review match" }[
      review.action
    ];
  return (
    <article
      className="reportException"
      tabIndex={-1}
      ref={!action && row.blocked ? focus : null}
    >
      <div>
        <strong>{row.label}</strong>
        <small>
          {review.month ? monthName(review.month) : "Month unknown"}
          {row.zone && " · " + row.zone}
        </small>
      </div>
      <div>
        <strong>{review.reason}</strong>
        <p>
          {review.missingDates > 0 && (
            <b>
              {review.missingDates} Published{" "}
              {review.missingDates === 1 ? "record" : "records"} without a
              usable date.{" "}
            </b>
          )}
          {info.help}
        </p>
      </div>
      <div className="exceptionActions">
        {action && (
          <button
            ref={focus}
            className="btn"
            aria-label={action + " for " + row.label}
            data-match-client={row.id}
            aria-disabled={busy || waiting}
            onClick={() => inspect(row)}
          >
            {waiting ? "Checking…" : action}
            <ArrowRight />
          </button>
        )}
        {!row.blocked && (
          <button
            className={action ? "text" : "btn"}
            aria-label={"Preview draft for " + row.label}
            ref={!action ? focus : null}
            onClick={() => open(row)}
          >
            Preview draft
          </button>
        )}
        {!action && row.blocked && (
          <span>
            {review.code === "zone" ? "Check source" : "Access paused"}
          </span>
        )}
      </div>
    </article>
  );
}

function Overview({
  data,
  readOnly,
  offline,
  open,
  view,
  setView,
  children,
  origin,
  followException,
  cancelNavigation,
  refresh,
  busy,
}) {
  const { rows, prior } = data;
  const stats = portfolio(rows);
  const exceptions = view.filter === "blocked";
  const [checking, setChecking] = useState(null);
  const matches = reportRows(rows, view);
  const queue = exceptions
    ? exceptionQueue(matches, view.group, view.sort === "priority")
    : null;
  const visible = queue?.items || matches;
  const inspect = async (row) => {
    if (busy || !followException || checking === row.id) return;
    setChecking(row.id);
    try {
      await followException(row, data.month, view, () => refresh());
    } finally {
      setChecking((current) => (current === row.id ? null : current));
    }
  };
  const latest = data.month === "latest";
  const mixed =
    latest && new Set(rows.map((r) => r.review.month).filter(Boolean)).size > 1;
  const batch = visible
    .filter(needsReview)
    .map(({ id, review }) => ({ id, review: { month: review.month } }));
  const total = (state) => rows.filter((r) => r.review.state === state).length;

  const peak = Math.max(1, ...rows.map((r) => r.published));
  const update = (patch) => {
    cancelNavigation();
    setChecking(null);
    setView({
      ...view,
      limit: 25,
      ...(patch.filter ? { group: "" } : {}),
      ...patch,
    });
  };
  // Within the same response an exact row reference disambiguates broken
  // IDs. Across reloads restore only unique IDs or fall back to the heading.
  const pointsTo = (row) =>
    origin.current === row ||
    (row.review.code !== "identity" && row.id && row.id === origin.current);
  const back = useRef(null);
  const heading = useRef(null);
  useEffect(() => {
    if (origin.current !== null && origin.current !== undefined) {
      const index = visible.findIndex(pointsTo);
      if (index >= view.limit) {
        setView((previous) => ({
          ...previous,
          limit: Math.ceil((index + 1) / 25) * 25,
        }));
        return;
      }
      (back.current && !back.current.disabled
        ? back.current
        : heading.current
      )?.focus();
    }
    origin.current = null;
  }, [view.limit, view.filter]);
  const filters = [
    ["all", "All clients", rows.length],
    ...Object.entries(reviewLabels).map(([state, label]) => [
      state,
      label,
      total(state),
    ]),
    ["issues", "Failed or partial", stats.issues],
    ["missing", "None published", stats.missing],
    ["lower", "Fewer published", stats.lower],
  ];
  return (
    <>
      <section className="reportCycle">
        <div>
          <h3>
            {exceptions
              ? "Month-end exceptions"
              : latest
                ? "Latest closed month per client"
                : monthName(data.month)}{" "}
            ·{" "}
            {exceptions
              ? total("blocked") + " not ready"
              : total("approved") + " of " + rows.length + " approved"}
          </h3>
          {exceptions ? (
            <p>
              {offline
                ? "Offline snapshot. Make corrections in the connected workspace."
                : readOnly
                  ? "Read-only. Ask a writable agency operator to make corrections."
                  : "Check the first blocker for each client. Nothing syncs automatically."}{" "}
              Refresh to check saved records again.
            </p>
          ) : (
            <p>
              {offline
                ? "Offline approvals stay in this tab. "
                : readOnly
                  ? "Read-only workspace. "
                  : ""}
              {latest
                ? "Drafts roll forward when each client’s month closes. "
                : "Saved activity for the selected month. "}
              Review one report at a time. Nothing is sent.
            </p>
          )}
        </div>
        {exceptions ? (
          <button className="btn" onClick={() => update({ filter: "all" })}>
            <ArrowLeft /> All reports
          </button>
        ) : (
          total("blocked") > 0 && (
            <button
              className="btn"
              onClick={() => update({ filter: "blocked", sort: "priority" })}
            >
              Exceptions ({total("blocked")})
            </button>
          )
        )}
        {!exceptions &&
          (batch.length > 0 ? (
            <button
              className="btn primary"
              onClick={() => open(batch[0], batch, 0)}
            >
              Review drafts ({batch.length}) <ArrowRight />
            </button>
          ) : (
            <span>No drafts to review in this view</span>
          ))}
      </section>
      {!mixed && !exceptions && (
        <div className="reportSummary">
          <div>
            <strong>
              {stats.published || stats.complete
                ? stats.published.toLocaleString()
                : "N/A"}
            </strong>
            <h3>Posts marked Published</h3>
          </div>
          <div className="reportBasis">
            <b>
              {stats.active} of {rows.length - stats.blocked} clients in these
              totals have posts marked Published.
            </b>
            <p>
              Saved statuses by client-local scheduled date, not actual
              publication time. Reach, clicks and engagement are unavailable.
            </p>
          </div>
        </div>
      )}
      <div className="reportSync">{children}</div>
      {!stats.complete && !exceptions && (
        <p className="reportNote">
          Not ready: check profile ownership, time zone, Published dates and the
          last post sync. These reports cannot be approved or exported.{" "}
          {stats.blocked > 0 && (
            <strong>
              {stats.blocked} excluded from totals. Check the reason in each
              row.
            </strong>
          )}
        </p>
      )}
      {!exceptions && (
        <div className="reportFilters" role="group" aria-label="Filter clients">
          {filters.map(([key, label, count]) => (
            <button
              type="button"
              key={key}
              aria-pressed={view.filter === key}
              onClick={() =>
                update({
                  filter: key,
                  ...(key === "blocked" ? { sort: "priority" } : {}),
                })
              }
            >
              {label} <b>{count}</b>
            </button>
          ))}
        </div>
      )}
      <div className="reportTable">
        <div className="reportQuery">
          <h2 aria-live="polite" ref={heading} tabIndex={-1}>
            {visible.length} {visible.length === 1 ? "client" : "clients"}
          </h2>
          <label>
            <Search size={16} />
            <input
              type="search"
              aria-label="Search clients"
              placeholder="Search clients"
              value={view.query}
              onChange={(e) => update({ query: e.target.value })}
            />
          </label>
          {exceptions && (
            <select
              aria-label="Filter blocker"
              value={view.group}
              onChange={(e) => update({ group: e.target.value })}
            >
              <option value="">All reasons ({queue.total})</option>
              {Object.entries(exceptionGroups).map(([key, label]) => (
                <option value={key} key={key}>
                  {label} ({queue.counts[key]})
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Sort clients"
            value={view.sort}
            onChange={(e) => update({ sort: e.target.value })}
          >
            <option value="priority">Priority first</option>
            {!exceptions && <option value="published">Most published</option>}
            {!exceptions && <option value="change">Largest decline</option>}
            <option value="name">Client name</option>
          </select>
        </div>
        {exceptions ? (
          <p className="reportHint">
            {latest ? "Latest closed month per client" : monthName(data.month)}{" "}
            · Approval and export stay paused until the evidence is complete.
          </p>
        ) : (
          <>
            <p className="reportHint">
              {latest
                ? "Change compares each client’s closed month with the month before it."
                : "Change compares published post counts with " +
                  monthName(prior) +
                  "."}{" "}
              A zero may reflect incomplete history.
            </p>
            <div className="reportRow reportColumns" aria-hidden="true">
              <span>Client</span>
              <span>Published</span>
              <span>Change</span>
              <span>Active days</span>
              <span>Failed / partial</span>
              <span>Report</span>
            </div>
          </>
        )}
        {visible.slice(0, view.limit).map((r, index) =>
          exceptions ? (
            <ExceptionRow
              key={r.review.code === "identity" ? "invalid:" + index : r.id}
              row={r}
              open={open}
              inspect={
                followException && !offline && !readOnly ? inspect : null
              }
              waiting={checking === r.id}
              busy={busy}
              focus={pointsTo(r) ? back : null}
            />
          ) : (
            <div
              className="reportRow"
              key={
                r.review.code === "identity"
                  ? JSON.stringify([index, r.id])
                  : r.id
              }
            >
              <div>
                <b>{r.label}</b>
                <small>
                  {latest && r.review.month
                    ? monthName(r.review.month) + " · "
                    : ""}
                  {r.reason || r.zone}
                </small>
                <em className={"reportState rs-" + r.review.state}>
                  {reviewLabels[r.review.state]}
                </em>
              </div>
              <div className="reportVolume">
                <i
                  aria-hidden="true"
                  style={{ "--width": (r.published / peak) * 100 + "%" }}
                />
                <span>Published</span>{" "}
                <b>{r.complete || r.published ? r.published : "N/A"}</b>
              </div>
              <div className={r.delta < 0 ? "reportDown" : ""}>
                <span>Change</span> {r.delta === null ? "N/A" : signed(r.delta)}
              </div>
              <div>
                <span>Active days</span> {r.complete || r.days ? r.days : "N/A"}
              </div>
              <div className={r.issues ? "reportAlert" : ""}>
                <span>Failed / partial</span>{" "}
                {r.complete || r.issues ? r.issues : "N/A"}
              </div>
              <button
                className="btn"
                data-match-client={r.id}
                aria-label={
                  (r.blocked ? "View blocker for " : "View report for ") +
                  r.label
                }
                ref={pointsTo(r) ? back : null}
                onClick={() => {
                  if (!r.blocked) return open(r);
                  origin.current = r;
                  update({
                    filter: "blocked",
                    sort: "priority",
                    limit: view.limit,
                  });
                }}
              >
                {r.blocked ? "View blocker" : "View report"} <ArrowRight />
              </button>
            </div>
          ),
        )}
        {visible.length === 0 && (
          <div className="reportEmpty">
            No matching clients.{" "}
            <button
              className="btn"
              onClick={() => {
                update({ filter: exceptions ? "blocked" : "all", query: "" });
                heading.current?.focus();
              }}
            >
              Clear filters
            </button>
          </div>
        )}
        {visible.length > view.limit && (
          <div className="reportEmpty">
            <button
              className="btn"
              onClick={() => {
                origin.current = visible[view.limit];
                update({ limit: view.limit + 25 });
              }}
            >
              Show {Math.min(25, visible.length - view.limit)} more
            </button>
          </div>
        )}
      </div>
    </>
  );
}
