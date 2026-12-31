import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, RotateCcw } from "lucide-react";
import { checkTotals, copyChecks, prepLimit, purposes } from "./editorial.js";
import "./batch-editor.css";

const amount = (n, label) => n + " " + label + (n === 1 ? "" : "s");
const shortDate = (when) =>
  new Date(when + "Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
const guideLabels = {
  voice: "Writing style",
  audience: "Audience",
  serviceArea: "Service area",
  preferredCta: "Call to action",
  avoidPhrases: "Blocked phrases",
  guidelines: "Editorial notes",
};
function Guide({ plan }) {
  const entries = Object.entries(plan.guide);
  const cue = [plan.guide.voice, plan.guide.audience]
    .filter(Boolean)
    .map((x) => (x.length > 55 ? x.slice(0, 52) + "…" : x))
    .join(" · ");
  return (
    <details className="copyGuide">
      <summary>
        Brand guide ·{" "}
        {cue ||
          (entries.length
            ? amount(entries.length, "saved field")
            : "No saved guidance")}
      </summary>
      <dl>
        {entries.map(([k, v]) => (
          <div key={k}>
            <dt>{guideLabels[k]}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {plan.notes.length > 0 && <p>{plan.notes.join(" · ")}</p>}
    </details>
  );
}
function mix(plan) {
  return purposes
    .map((p) => [p, plan.drafts.filter((d) => d.purpose === p).length])
    .filter(([, n]) => n)
    .map(([k, n]) => k + " " + n)
    .join(" · ");
}

function PostCopy({ plan, row, i, check, update, disabled }) {
  const draft = plan.drafts[i],
    cta = plan.guide.preferredCta;
  const id = "prep-copy-" + i;
  const changed = row.caption !== draft.caption;
  return (
    <li>
      <div className="copyMeta">
        <label htmlFor={id}>
          {shortDate(row.when)} · {draft.purpose} · {draft.topic}
        </label>
        {changed && (
          <button
            className="text"
            disabled={disabled}
            onClick={() => {
              update(i, draft.caption);
              document.getElementById(id)?.focus();
            }}
            aria-label={"Reset " + shortDate(row.when) + " caption"}
          >
            <RotateCcw size={13} />
            Reset
          </button>
        )}
      </div>
      <textarea
        id={id}
        rows={3}
        disabled={disabled}
        aria-invalid={!!check.blockers.length}
        aria-describedby={id + "-notes"}
        value={row.caption}
        onChange={(e) => update(i, e.target.value)}
      />
      <div id={id + "-notes"} className="copyFeedback">
        <div className="copyMeta">
          <small>
            {changed ? "Edited · " : ""}
            {row.caption.length.toLocaleString()} / {prepLimit.toLocaleString()}
          </small>
          {cta && !row.caption.includes(cta) && (
            <button
              type="button"
              className="text"
              disabled={disabled}
              onClick={() => {
                update(
                  i,
                  [row.caption.trimEnd(), cta].filter(Boolean).join(" "),
                );
                document.getElementById(id)?.focus();
              }}
            >
              Add saved CTA
            </button>
          )}
        </div>
        {!check.blockers.length && !check.advice.length ? null : (
          <p className={check.blockers.length ? "copyBlock" : "copyHint"}>
            {check.blockers.length
              ? check.blockers.join(" ")
              : check.advice.join(" ")}
          </p>
        )}
      </div>
    </li>
  );
}
function Recap({ plans, checked, copy, jump }) {
  const total = plans.reduce((n, p) => n + p.count, 0);
  const flagged = checked.checks.reduce(
    (n, g) => n + checkTotals(g.items).flagged,
    0,
  );
  return (
    <>
      <div>
        <h3>Check the batch</h3>
        <p>
          All {total} drafts need human review · {flagged} with copy flags.
          These checks don’t verify facts or compliance.
        </p>
      </div>
      <div
        className="prepList"
        role="region"
        aria-label="Selected workspaces"
        tabIndex={0}
      >
        {plans.map((p, i) => {
          const flags = checkTotals(checked.checks[i].items).flagged;
          const changes = copy[i].rows.filter(
            (r, j) => r.caption !== p.drafts[j].caption,
          ).length;
          return (
            <div className="prepRow" key={p.ref}>
              <span>
                <strong>{p.name}</strong>
                <small>
                  {p.month} · {amount(p.count, "draft")} · {changes} edited ·{" "}
                  {flags} flagged
                </small>
                <small>Planned: {mix(p)}</small>
                {p.guide.guidelines && <small>Check editorial notes</small>}
              </span>
              <button
                className="text"
                onClick={() => jump(i)}
                aria-label={"Check copy for " + p.name}
              >
                Check copy
              </button>
            </div>
          );
        })}
      </div>
      <div className="prepNotes">
        <strong>Before review</strong>
        <p>
          Verify claims and brand guidance for each client. Choose accounts and
          add any required media in All posts.
        </p>
      </div>
      <p>
        Save only the checked copy as drafts visible to existing workspace
        editors. Nothing enters review, gets scheduled or publishes.
      </p>
    </>
  );
}

// The immutable server proposal is never edited. Keep transient copy only
// in this dialog's memory. A new edition always requires a new recheck.
export default function BatchEditor({
  batch,
  index,
  jump,
  start,
  commit,
  renew,
  memory,
  clearNotice,
  request,
  onRevoked,
}) {
  const { plans, expires, context, ...proof } = batch;
  const [copy, setCopy] = useState(() => memory.current.copy);
  const [checked, setChecked] = useState(null),
    [checking, busy] = useState(false),
    [error, fail] = useState("");
  const [expired, expire] = useState(() => Date.now() >= expires);
  const active = useRef(true),
    running = useRef(false),
    firstIssue = useRef(null);
  const current = plans[index];
  const currentRows = copy[index]?.rows;
  const checks = current
    ? checked?.checks[index]?.items || copyChecks(current, currentRows)
    : [];
  const totals = checkTotals(checks);
  const total = plans.reduce((n, p) => n + p.count, 0);
  useEffect(() => {
    active.current = true;
    const timer = setTimeout(
      () => expire(true),
      Math.max(0, expires - Date.now()),
    );
    return () => {
      active.current = false;
      clearTimeout(timer);
    };
  }, [expires]);
  useEffect(() => {
    if (firstIssue.current !== null) {
      const field = document.getElementById("prep-copy-" + firstIssue.current);
      field?.focus();
      field?.scrollIntoView({ block: "center" });
      firstIssue.current = null;
    }
  }, [checking, index, error]);
  function go(i) {
    if (running.current) return;
    clearNotice();
    memory.current.index = Math.min(i, plans.length - 1);
    fail("");
    jump(i);
  }
  function update(i, caption) {
    if (running.current) return;
    clearNotice();
    const next = copy.map((g, j) =>
      j === index
        ? {
            ...g,
            rows: g.rows.map((r, k) => (i === k ? { ...r, caption } : r)),
          }
        : g,
    );
    memory.current.copy = next;
    memory.current.dirty = next.some((g, j) =>
      g.rows.some((r, k) => r.caption !== plans[j].drafts[k].caption),
    );
    setChecked(null);
    fail("");
    setCopy(next);
  }
  async function advance() {
    if (document.hidden || running.current || !current) return;
    const first = checks.findIndex((row) => row.blockers.length);
    if (first !== -1) {
      const field = document.getElementById("prep-copy-" + first);
      field?.focus();
      field?.scrollIntoView({ block: "center" });
      return;
    }
    if (index + 1 < plans.length) return go(index + 1);
    if (Date.now() >= expires) return expire(true);
    running.current = true;
    busy(true);
    fail("");
    try {
      const data = await request("/api/agency/content-prep/recheck", {
        ...proof,
        expires,
        copy,
      });
      if (!active.current || document.hidden) return;
      if (
        data.operation !== proof.operation ||
        data.checks?.length !== plans.length ||
        !plans.every(
          (p, i) =>
            data.checks[i]?.ref === p.ref &&
            data.checks[i].items?.length === p.count &&
            data.checks[i].items.every(
              (x, j) =>
                x.when === p.drafts[j].when &&
                Array.isArray(x.blockers) &&
                Array.isArray(x.advice),
            ),
        )
      )
        throw Error();
      const bad = data.checks.findIndex((g) =>
        g.items.some((x) => x.blockers.length),
      );
      if (bad !== -1) {
        setChecked(data);
        firstIssue.current = data.checks[bad].items.findIndex(
          (x) => x.blockers.length,
        );
        memory.current.index = bad;
        jump(bad);
        fail("Fix the highlighted copy before checking the batch again.");
      } else {
        if (!data.review || !data.edition) throw Error();
        setChecked(data);
        jump(plans.length);
      }
    } catch (e) {
      if (e.status === 401 || e.status === 403) return onRevoked();
      if (!active.current || document.hidden) return;
      if (e.status === 409) expire(true);
      else
        fail(
          "Couldn’t check the batch. Your changes are still here. Try again.",
        );
    } finally {
      running.current = false;
      if (active.current) busy(false);
    }
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {current ? (
        <>
          <div className="copyHead">
            <small>
              Client {index + 1} of {plans.length} · {current.month} · 9 AM ·{" "}
              {current.zone}
            </small>
            <h3>{current.name}</h3>
            <p>Planned mix: {mix(current)}</p>
            <Guide key={current.ref} plan={current} />
          </div>
          <div className="copyStatus" role="status">
            {checking
              ? "Checking saved history…"
              : totals.blocked
                ? amount(totals.blocked, "draft") + " to fix"
                : totals.flagged
                  ? amount(totals.flagged, "draft") + " to check"
                  : "No local copy flags"}{" "}
            · {current.count} total
          </div>
          <ol
            key={current.ref}
            className="prepList copyList"
            tabIndex={0}
            aria-label={"Proposed drafts for " + current.name}
          >
            {currentRows.map((row, i) => (
              <PostCopy
                key={row.when}
                {...{
                  plan: current,
                  row,
                  i,
                  update,
                  check: checks[i],
                  disabled: checking,
                }}
              />
            ))}
          </ol>
        </>
      ) : (
        <Recap {...{ plans, checked, copy }} jump={go} />
      )}
      {expired ? (
        <div role="alert">
          This preview expired or changed. Recheck to keep edits if the saved
          context still matches.
        </div>
      ) : (
        <small>
          Preview expires at{" "}
          {new Date(expires).toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
          })}
          . We’ll check saved history before you confirm.
        </small>
      )}
      <div className="prepFoot">
        <button
          className="btn"
          disabled={checking}
          onClick={() => (index ? go(index - 1) : start())}
        >
          <ArrowLeft size={15} />
          {index ? "Back" : "Selection"}
        </button>
        {index > 0 && (
          <button className="text" disabled={checking} onClick={start}>
            Change clients
          </button>
        )}
        {expired ? (
          <button className="btn primary" disabled={checking} onClick={renew}>
            Recheck preview
          </button>
        ) : current ? (
          <button className="btn primary" disabled={checking} onClick={advance}>
            {totals.blocked
              ? "Find first issue"
              : index === plans.length - 1
                ? "Check batch"
                : "Next client"}
            <ChevronRight size={16} />
          </button>
        ) : (
          <button
            className="btn primary"
            disabled={!checked?.review || checking}
            onClick={() =>
              commit({ copy, review: checked.review, edition: checked.edition })
            }
          >
            Save {amount(total, "draft")}
          </button>
        )}
      </div>
    </>
  );
}
