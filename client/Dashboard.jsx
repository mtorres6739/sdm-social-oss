import React, { useMemo, useRef, useEffect } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronRight,
  ChevronDown,
  ClipboardCheck,
  RefreshCw,
  Search,
  TriangleAlert,
  UsersRound,
  X,
} from "lucide-react";
import {
  agencyOverview,
  calendarDay,
  coverageLabels,
  labelDate,
  workQueue,
  taskCount,
  queueIntent,
  queueDestination,
} from "./dashboard.js";
import { horizons, scheduleChecks } from "./summary.js";
import { GroupActions } from "./AccountHealth.jsx";
import { followUpHours } from "./approvals.js";

const plural = (n, label) =>
  n.toLocaleString() + " " + label + (n === 1 ? "" : "s");
const filters = {
  priority: "Needs attention",
  risks: "Schedule risks",
  approvals: "Review & approvals",
  diagnostics: "Calendar checks",
  issues: "Publishing issues",
  connections: "Connections",
  overdue: "Follow-ups",
  revisions: "Revisions",
  approved: "Approved",
  review: "Awaiting review",
  drafts: "Drafts",
  scheduled: "Scheduled",
  ...coverageLabels,
  all: "All clients",
};
const shortcuts = [
  "priority",
  "issues",
  "overdue",
  "revisions",
  "connections",
  "empty",
];
const commandShortcuts = [
  "priority",
  "issues",
  "overdue",
  "connections",
  "diagnostics",
  "check",
  "ending",
];
const stamp = (value) =>
  value
    ? new Date(value).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "unknown";
const colors = {
  continuing: "#249d80",
  ending: "#ecab38",
  empty: "#f36a4d",
  check: "#a2a9b9",
  matches: "#8665b4",
};

function Coverage({ data, choose, filter, horizon }) {
  const total = data.rows.length;
  let start = 0;
  const arcs = Object.entries(data.groups).map(([key, n]) => {
    const from = start;
    start += total ? (n / total) * 100 : 0;
    return colors[key] + " " + from + "% " + start + "%";
  });
  return (
    <section className="dashPanel dashCoverage">
      <h2>Schedule coverage</h2>
      <p>Next {horizon} days · by client</p>
      <div className="dashSplit">
        <div
          className="dashRing"
          aria-hidden="true"
          style={{
            background: total
              ? "conic-gradient(" + arcs.join(",") + ")"
              : "var(--line)",
          }}
        >
          <div>
            <strong>{total}</strong>
            {total === 1 ? "client" : "clients"}
          </div>
        </div>
        <div className="dashLegend">
          {Object.entries(coverageLabels)
            .filter(([key]) => key !== "matches" || data.groups.matches)
            .map(([key, label]) => (
              <button
                key={key}
                onClick={() => choose(key)}
                aria-pressed={filter === key}
                title={
                  key === "check"
                    ? "Missing timezone or unverified schedule"
                    : label
                }
              >
                <i style={{ background: colors[key] }} />
                {label}
                <strong>{data.groups[key]}</strong>
                <ChevronRight size={14} />
              </button>
            ))}
        </div>
      </div>
    </section>
  );
}

function Timeline({ data, day, choose }) {
  const { days, start } = data;
  const max = Math.max(...days, 1);
  return (
    <section className="dashPanel dashTimeline">
      <h2>Publishing schedule</h2>
      <p>
        {plural(data.scheduled, "post")} · {plural(data.withPosts, "client")} ·
        client-local time
      </p>
      <div className="dashScroll" tabIndex={days.length > 7 ? 0 : undefined}>
        <div
          className="dashChart"
          data-days={days.length}
          style={{
            "--days": days.length,
            "--slot": max > 999 ? "36px" : max > 99 ? "28px" : "24px",
          }}
          aria-label="Scheduled posts by day"
          role="group"
        >
          {days.map((n, i) => {
            const date = start && calendarDay(start, i);
            const label = i === 0 ? "Today" : date ? labelDate(date) : "+" + i;
            const desc =
              (date
                ? labelDate(date)
                : i
                  ? "In " + plural(i, "day")
                  : "Today") +
              ": " +
              plural(n, "scheduled post");
            return (
              <button
                key={i}
                title={desc}
                aria-label={desc}
                aria-pressed={day === i}
                onClick={() => choose("scheduled", i)}
              >
                <span
                  className="dashBar"
                  style={{ height: (n / max) * 100 + "%" }}
                >
                  <strong>{n}</strong>
                </span>
                <span className="dashTick">{label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export default function Dashboard({
  setup = false,
  snapshot,
  groupProps,
  openHealth,
  openPrep,
  openApprovals,
  items,
  view,
  update,
  refresh,
  refreshing,
  change,
  cancelNavigation,
  canMatch,
  showBrief,
  meta,
  Avatar,
  Logo,
  go,
}) {
  const { horizon, filter, query, day, limit } = view;
  const data = useMemo(() => agencyOverview(items, horizon), [items, horizon]);
  const queue = useRef(null);
  const prep = useRef(null),
    approvals = useRef(null),
    daily = useRef(null);
  useEffect(() => {
    if (view.focusApprovals && approvals.current) {
      (view.focusApprovals === "daily"
        ? daily.current
        : approvals.current
      )?.focus();
      update((v) => ({ ...v, focusApprovals: false }));
    }
  }, [view.focusApprovals, update, snapshot]);
  useEffect(() => {
    if (view.focusPrep && prep.current) {
      prep.current.focus();
      update((v) => ({ ...v, focusPrep: false }));
    }
  }, [view.focusPrep, update, snapshot]);
  const activity = useRef(null);
  const quick = snapshot ? commandShortcuts : shortcuts;
  const priorities = workQueue(data.rows, "priority");
  const approvalQueue = workQueue(data.rows, "approvals");
  const choices = workQueue(data.rows, filter, query, day);
  const actionCount = taskCount(choices);
  const active = view.expanded;
  const patch = (values) => {
    cancelNavigation();
    update((prev) => ({ ...prev, expanded: null, limit: 10, ...values }));
  };
  // After a refresh or return, the same task might no longer exist.
  // Prefer the original control, then that client, then its successor.
  useEffect(() => {
    const target = view.returnTo;
    if (!target || !queue.current) return;
    const rows = [...queue.current.querySelectorAll(".dashRow")];
    const row =
      rows.find((el) => el.dataset.client === target.id) ||
      rows[Math.min(rows.length - 1, target.index)];
    const control =
      [...(row?.querySelectorAll("[data-task]") || [])].find(
        (el) => el.dataset.task === target.key,
      ) ||
      row?.querySelector(".dashAction") ||
      queue.current;
    control.focus({ preventScroll: true });
    control.scrollIntoView({ block: "center" });
    update((prev) => ({ ...prev, returnTo: null }));
  }, [view.returnTo, update]);
  const open = (row, index, task = row) => {
    const { client, date } = task;
    const action = queueDestination(task.action, meta.readOnly);
    change(
      client.id,
      false,
      action.page,
      action.filter,
      action.modal,
      date,
      queueIntent(task, index, view, row === task),
    );
  };
  function choose(key, offset = null) {
    patch({ filter: key, day: offset, query: "" });
    focusQueue();
  }
  function focusQueue() {
    queue.current?.focus({ preventScroll: true });
    queue.current?.scrollIntoView({ block: "start" });
  }
  const holds = workQueue(data.rows, "matches");
  const holdCounts = ["review", "pending", "unassigned"].map(
    (state) => holds.filter((x) => x.client.matchState === state).length,
  );
  const commandMetrics = [
    [
      "priority",
      "Needs attention",
      priorities.length,
      plural(taskCount(priorities), "action") +
        " across " +
        plural(items.length, "client"),
      TriangleAlert,
    ],
    [
      "risks",
      "Schedule risks",
      data.groups.empty + data.groups.ending,
      data.groups.empty + " empty · " + data.groups.ending + " ending",
      CalendarDays,
    ],
    [
      "approvals",
      "Review & approvals",
      approvalQueue.length,
      plural(data.review, "post") + " in review · " + data.overdue + " overdue",
      ClipboardCheck,
    ],
    [
      "matches",
      "Profile holds",
      data.groups.matches || 0,
      [
        holdCounts[0] && holdCounts[0] + " to review",
        holdCounts[1] && holdCounts[1] + " pending",
        holdCounts[2] && holdCounts[2] + " unassigned",
      ]
        .filter(Boolean)
        .join(" · ") || "No paused clients",
      UsersRound,
    ],
  ];
  const metrics = [
    [
      "all",
      "Total clients",
      items.length,
      data.connected + " with active accounts",
      UsersRound,
    ],
    [
      "scheduled",
      "Scheduled posts",
      data.scheduled,
      "Next " + horizon + " days · " + data.days[0] + " today",
      CalendarDays,
    ],
    [
      "review",
      "Awaiting review",
      data.review,
      data.overdue + " waiting " + followUpHours + "h+",
      ClipboardCheck,
    ],
    [
      "issues",
      "Publishing issues",
      data.issues,
      plural(data.rows.filter((r) => r.actions.issues).length, "client") +
        " · all dates",
      TriangleAlert,
    ],
  ];
  const stats = (values, command = false) => (
    <div
      className="dashStats"
      role="group"
      aria-label={
        command
          ? "Agency totals in clients, categories overlap"
          : "Agency activity"
      }
    >
      {values.map(([key, label, value, detail, Icon]) => (
        <button
          key={key}
          className={"dashMetric dm-" + key}
          onClick={() => choose(key)}
          aria-pressed={filter === key && day === null && !query.trim()}
        >
          <span>
            <Icon size={17} />
            {label}
            <ArrowUpRight size={15} />
          </span>
          <strong>
            {value.toLocaleString()}
            {command && <span> {value === 1 ? "client" : "clients"}</span>}
          </strong>
          <small>{detail}</small>
        </button>
      ))}
    </div>
  );
  const charts = (
    <div className="dashCharts">
      <Timeline key={horizon} {...{ data, day, choose }} />
      <Coverage {...{ data, filter, horizon, choose }} />
    </div>
  );
  const sync = meta.syncedAt && new Date(meta.syncedAt);
  // The setup guide above already explains what to do next.
  if (!items.length && setup) return null;
  if (!items.length)
    return (
      <div className="dashEmpty">
        <UsersRound size={32} />
        <h2>No client workspaces yet</h2>
        <p>
          Connect your agency accounts and sync clients to see their schedules
          and reviews here.
        </p>
        <button className="btn" onClick={() => go("Settings")}>
          Agency settings
        </button>
      </div>
    );
  return (
    <div className={snapshot ? "agencyDash commandCenter" : "agencyDash"}>
      <div className="dashControls">
        <div className="dashFresh">
          <button
            onClick={refresh}
            disabled={refreshing}
            title="Reload saved data without contacting providers"
            aria-label="Refresh dashboard"
          >
            <RefreshCw size={15} />
          </button>
          <span>
            {refreshing ? (
              "Refreshing…"
            ) : snapshot ? (
              <>
                <b>Saved data</b> · Checked {stamp(snapshot.checkedAt)}
                <br />
                Last post import: {stamp(snapshot.postsSyncedAt)}
              </>
            ) : sync && Number.isFinite(sync.getTime()) ? (
              "Last import or sync: " +
              sync.toLocaleString("en-US", {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })
            ) : (
              "Last sync unknown"
            )}
          </span>
        </div>
        {snapshot && (
          <button className="btn prepEntry" ref={prep} onClick={openPrep}>
            <CalendarDays size={15} />
            Content prep
          </button>
        )}
        {snapshot && openApprovals && (
          <button
            className="btn approvalEntry"
            ref={approvals}
            onClick={() => openApprovals(false)}
          >
            <ClipboardCheck size={15} />
            Approval center
          </button>
        )}
        {openHealth && (
          <button className="btn healthEntry" onClick={openHealth}>
            <Check size={15} />
            Account health
          </button>
        )}
        {snapshot ? (
          <button
            className="dailyJump"
            onClick={() => {
              activity.current?.focus({ preventScroll: true });
              activity.current?.scrollIntoView({ block: "start" });
            }}
          >
            Schedule charts <ChevronDown size={15} />
          </button>
        ) : (
          <button className="dailyJump" onClick={focusQueue}>
            Jump to queue <ChevronDown size={15} />
          </button>
        )}
        <div role="group" aria-label="Schedule window" className="dashPeriod">
          {horizons.map((n) => (
            <button
              key={n}
              aria-pressed={horizon === n}
              onClick={() => patch({ horizon: n, day: null })}
            >
              {n} days
            </button>
          ))}
        </div>
      </div>
      {snapshot ? (
        <>
          {stats(commandMetrics, true)}
          <GroupActions snapshot={snapshot} {...groupProps} />
        </>
      ) : (
        <>
          {stats(metrics)}
          {charts}
        </>
      )}
      <section
        className="dashQueue dashPanel"
        ref={queue}
        tabIndex={-1}
        aria-label="Client work queue"
      >
        <div className="dashQueueHead">
          <div className="dailyTitle">
            <h2>Daily work queue</h2>
            <p aria-live="polite">
              {plural(choices.length, "client")}
              {filter === "priority" && " · " + plural(actionCount, "action")}
              {snapshot && query.trim() && " · filtered"}
            </p>
          </div>
          {snapshot && openApprovals && (
            <button
              ref={daily}
              className="btn dailyEntry"
              onClick={() => openApprovals(true)}
            >
              <ClipboardCheck size={15} />
              Daily follow-up
            </button>
          )}
          <label className="search">
            <Search />
            <input
              type="search"
              aria-label="Search client queue"
              placeholder="Find a client…"
              value={query}
              onChange={(e) => patch({ query: e.target.value })}
            />
          </label>
          <select
            aria-label="Filter work queue"
            value={filter}
            onChange={(e) => patch({ filter: e.target.value, day: null })}
          >
            {Object.entries(filters)
              .filter(
                ([key]) =>
                  snapshot ||
                  !["risks", "approvals", "diagnostics"].includes(key),
              )
              .map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
          </select>
        </div>
        <div className="dashShortcuts">
          {quick.map((key) => (
            <button
              key={key}
              aria-pressed={filter === key}
              onClick={() => patch({ filter: key, day: null })}
            >
              {key === "ending"
                ? "Ending soon"
                : key === "empty"
                  ? "Schedule gaps"
                  : filters[key]}{" "}
              <span>{workQueue(data.rows, key, query).length}</span>
            </button>
          ))}
        </div>
        {(day !== null || !quick.includes(filter) || query) && (
          <div className="dashScope">
            {day !== null
              ? (data.start
                  ? labelDate(calendarDay(data.start, day))
                  : day
                    ? "In " + plural(day, "day")
                    : "Today") + " · "
              : null}
            {filters[filter]} · {plural(choices.length, "client")}
            <button className="text" onClick={() => choose("priority")}>
              <X size={14} />
              Reset
            </button>
          </div>
        )}
        {!choices.length ? (
          <div className="dashEmpty">
            {query || filter !== "priority" ? (
              <p>No clients match this view.</p>
            ) : (
              <>
                <Check size={26} />
                <p>No outstanding priorities in this window.</p>
              </>
            )}
            <button className="text" onClick={() => choose("all")}>
              Show all clients
            </button>
          </div>
        ) : (
          <>
            <div className="dashColumns" aria-hidden="true">
              <span>Client</span>
              <span>Focus</span>
              <span>Next {horizon} days</span>
              <span>Action</span>
            </div>
            {choices.slice(0, limit).map((row, index) => {
              const {
                client: x,
                key,
                action,
                scheduled,
                reason,
                needs,
                group,
              } = row;
              const held = group === "matches";
              const others = needs.filter((k) => k !== key && !held);
              if (
                snapshot &&
                filter === "approvals" &&
                key !== "review" &&
                row.actions.review &&
                x.approvals.count > x.approvals.due
              )
                others.push("review");
              const expanded = active === x.id && others.length > 0;
              const label =
                held && !canMatch
                  ? "View hold"
                  : queueDestination(action, meta.readOnly).cta;
              return (
                <div className="dashRow" key={x.id} data-client={x.id}>
                  <div className="briefClient">
                    <button
                      className="dashName"
                      title={"Open " + x.name + " calendar"}
                      data-task="all"
                      onClick={() =>
                        open(row, index, workQueue([row], "all")[0])
                      }
                    >
                      <Avatar c={x} />
                      <span>{x.name}</span>
                    </button>
                    {showBrief && !held && (
                      <button
                        data-task="brief"
                        className="briefLink"
                        aria-label={"Client brief for " + x.name}
                        onClick={() => showBrief(x, index)}
                      >
                        Client brief <ChevronRight size={13} />
                      </button>
                    )}
                  </div>
                  <div className={"dashReason dr-" + key}>
                    <span>{reason}</span>
                    {!!others.length && (
                      <button
                        type="button"
                        className="dailyToggle"
                        aria-expanded={expanded}
                        aria-label={
                          (expanded ? "Hide" : "Show") +
                          " other actions for " +
                          x.name
                        }
                        onClick={() => {
                          cancelNavigation();
                          update((prev) => ({
                            ...prev,
                            expanded: expanded ? null : x.id,
                          }));
                        }}
                      >
                        {expanded ? "Less" : "+" + others.length + " more"}
                        <ChevronDown size={14} />
                      </button>
                    )}
                  </div>
                  <span className="dashVolume">
                    {held
                      ? "Paused"
                      : x.schedule && (!scheduleChecks(x) || scheduled)
                        ? plural(scheduled, "post")
                        : "Unknown"}
                    <span>
                      {!held &&
                        x.channels
                          .slice(0, 3)
                          .map((platform) => (
                            <Logo
                              key={platform}
                              platform={platform}
                              size={14}
                            />
                          ))}
                    </span>
                  </span>
                  <button
                    className="dashAction"
                    data-task={key}
                    aria-label={label + " for " + x.name}
                    onClick={() => open(row, index)}
                  >
                    {label}
                    <ArrowRight size={15} />
                  </button>
                  {expanded && (
                    <div
                      className="dailyMore"
                      role="group"
                      aria-label={"Other actions for " + x.name}
                    >
                      {others.map((k) => {
                        const [task] = workQueue([row], k);
                        const secondary = queueDestination(
                          task.action,
                          meta.readOnly,
                        );
                        return (
                          <div key={k} className="dailyTask">
                            <span>{task.reason}</span>
                            <button
                              className="dashAction"
                              data-task={k}
                              aria-label={secondary.cta + " for " + x.name}
                              onClick={() => open(row, index, task)}
                            >
                              {secondary.cta}
                              <ArrowRight size={15} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
            {choices.length > limit && (
              <button
                className="dashMore"
                onClick={() => {
                  cancelNavigation();
                  update((prev) => ({
                    ...prev,
                    limit: prev.limit + 10,
                    returnTo: {
                      id: choices[limit].client.id,
                      key: choices[limit].key,
                      index: limit,
                    },
                  }));
                }}
              >
                Show more clients ({choices.length - limit} left)
              </button>
            )}
          </>
        )}
      </section>
      {snapshot && (
        <section
          className="commandActivity"
          ref={activity}
          tabIndex={-1}
          aria-label="Schedule charts and agency activity"
        >
          <div className="healthLine">
            <h2>Agency activity</h2>
            <button className="text" onClick={focusQueue}>
              Back to queue
            </button>
          </div>
          {stats(metrics)}
          {charts}
        </section>
      )}
    </div>
  );
}
