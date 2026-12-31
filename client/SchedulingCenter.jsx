import React, { useEffect, useRef, useState } from "react";
import { TimingRoster, Planner, PlanSheet } from "./TimingViews.jsx";
import { followRequest } from "./follow.js";
import { canRestoreTimes, timingMatch, timingPost } from "./timing.js";
import { recordReview, reviewMatches } from "./approval-queue.js";

const path = "/api/agency/scheduling";
const empty = () => ({ keys: [], edits: {} });
const changed = "Saved details changed. Check this client again.";
const same = (r, value) => r.ref === value?.ref && r.context === value?.context;
// Deadlines use the server's clock and elapsed request time. The user's
// wall clock is not evidence of the server's preview lifetime.
const remaining = (data, proof) =>
  Math.min(data.row.deadline, proof?.expires ?? Infinity) -
  data.checkedAt -
  (performance.now() - data.start);
function asSelection(items) {
  return {
    keys: items.map((i) => i.key),
    edits: Object.fromEntries(items.map((i) => [i.key, i.proposed])),
  };
}
export default function SchedulingCenter({
  Modal,
  request,
  roster,
  onRevoked,
  open,
  resume,
  work,
  previous,
  close,
}) {
  const [view, options] = useState({
    query: "",
    filter: "approved",
    limit: 10,
    ...resume,
  });
  const update = (patch) => options((v) => ({ ...v, ...patch }));
  const [data, list] = useState(null),
    [detail, inspect] = useState(null),
    [batch, preview] = useState(null),
    [saved, showSaved] = useState(false);
  const [selection, setSelection] = useState(empty),
    [busy, wait] = useState("Checking saved calendars…"),
    [message, fail] = useState(""),
    [hidden, hide] = useState(document.hidden),
    [result, finish] = useState(null);
  const run = useRef(0),
    active = useRef(true),
    writing = useRef(false),
    attempt = useRef(null),
    draft = useRef(null),
    revoked = useRef(false),
    body = useRef(null);
  const valid = (n) =>
    active.current && !revoked.current && !document.hidden && run.current === n;
  const deny = () => {
    revoked.current = true;
    ++run.current;
    onRevoked();
  };
  function change(next) {
    draft.current = next.keys.length
      ? { ref: detail.row.ref, context: detail.row.context, selection: next }
      : null;
    setSelection(next);
  }
  function discard() {
    if (
      draft.current &&
      !window.confirm("Discard your unsaved timing selections?")
    )
      return false;
    draft.current = null;
    return true;
  }
  function dismiss() {
    if (writing.current || !discard()) return;
    ++run.current;
    close();
  }
  function clear() {
    list(null);
    inspect(null);
    showSaved(false);
    preview(null);
    setSelection(empty());
    fail("");
    finish(null);
  }
  function begin(label) {
    fail("");
    wait(label);
    return ++run.current;
  }
  function read(url, input, record, n) {
    // Independent of the view timeout, keep exact evidence until the operator
    // leaves this result. Never submit a second write for a lost reply.
    let waiting = true;
    return followRequest(
      async (route, value) => {
        const result = await request(route, value);
        if (
          record &&
          recordReview(record, attempt.current, result, {
            waiting,
            current: valid(n),
            hidden: document.hidden,
          }) &&
          active.current &&
          !revoked.current
        )
          status(result);
        return result;
      },
      url,
      input,
      deny,
      () => {},
    ).finally(() => {
      waiting = false;
    });
  }
  async function load(note = "", target, spotlight) {
    const n = begin("Checking saved calendars…"),
      start = performance.now();
    clear();
    try {
      const fresh = await read(path);
      if (!valid(n)) return;
      if (!Array.isArray(fresh.rows)) throw Error();
      if (draft.current) {
        const row = fresh.rows.find((x) => same(draft.current, x));
        if (row) return choose(row);
        // An earlier negative receipt can race the commit. Changed
        // evidence may be our own successful save, not a lost draft.
        if (attempt.current) return status();
        fail(
          "The workspace changed. Unsaved selections are hidden and can’t be applied. Recheck access or discard them.",
        );
        return;
      }
      attempt.current = null;
      list({ ...fresh, start });
      if (target) {
        const row = fresh.rows.find((x) => x.ref === target);
        if (row?.context) return choose(row, spotlight);
        note = "This workspace is no longer available for planning.";
      }
      fail(note);
    } catch {
      if (valid(n)) {
        if (attempt.current) return status();
        fail("Couldn’t load the scheduling center.");
      }
    } finally {
      if (valid(n)) wait("");
    }
  }
  async function choose(row, spot) {
    const n = begin("Checking approved posts…"),
      start = performance.now();
    update({ last: row.ref });
    try {
      const value = await read(
        path + "/" + row.ref + "?context=" + row.context,
      );
      if (!valid(n)) return;
      if (!same(row, value.row)) throw Error();
      const fresh = { ...value, start };
      if (attempt.current) {
        const record = attempt.current;
        const receipt = await read(
          path + "/receipt/" + record.operation,
          undefined,
          record,
          n,
        );
        if (!valid(n)) return;
        if (record.confirmed || reviewMatches(record, receipt))
          return status(receipt);
        if (
          !canRestoreTimes(
            record,
            receipt,
            draft.current,
            fresh.row,
            remaining(fresh),
          )
        )
          return status();
        // Deliberate recovery of unchanged inputs is not permission to write.
        attempt.current = null;
      }
      if (remaining(fresh) <= 0) return load(changed);
      if (spot) {
        if (
          spot.context !== fresh.row.context ||
          !fresh.items.some((i) => i.key === spot.key)
        )
          return load(
            "That approval changed. Reopen the post from the work queue.",
          );
        fresh.focus = spot.key;
      }
      inspect(fresh);
      list(null);
      if (draft.current && same(draft.current, fresh.row)) {
        setSelection(draft.current.selection);
        showSaved(false);
        fail("Restored unsaved times. Preview the plan again to confirm.");
      } else {
        const showPlan =
          !!fresh.saved &&
          (!spot || fresh.saved.some((i) => i.key === spot.key));
        // Inspecting an exception must not silently start an empty replacement
        // plan when other proposals have survived reconciliation.
        setSelection(
          !showPlan && fresh.saved ? asSelection(fresh.saved) : empty(),
        );
        showSaved(showPlan);
      }
    } catch (e) {
      if (!valid(n)) return;
      if (attempt.current) return status();
      if (e.status === 409) return load(changed);
      fail("Couldn’t check this calendar.");
    } finally {
      if (valid(n)) wait("");
    }
  }
  async function prepare(slots) {
    if (!detail || document.hidden) return;
    if (remaining(detail) <= 0) return load(changed);
    const n = begin("Checking times and destinations…");
    const { ref, context } = detail.row;
    try {
      const encoded = encodeURIComponent(
        slots.map((s) => s.key + "@" + s.when).join(","),
      );
      const value = await read(
        path + "/" + ref + "/preview?context=" + context + "&slots=" + encoded,
      );
      if (!valid(n)) return;
      if (
        !timingMatch(detail, slots, value) ||
        !Number.isSafeInteger(value.expires) ||
        remaining(detail, value) <= 0
      )
        return load(changed);
      preview(value);
    } catch (e) {
      if (valid(n)) {
        if (e.status === 409) return load(changed);
        fail(
          e.status === 422
            ? e.message
            : "Couldn’t check this plan. Check the times and try again.",
        );
      }
    } finally {
      if (valid(n)) wait("");
    }
  }
  async function status(reply) {
    const record = attempt.current;
    if (
      !record ||
      writing.current ||
      !active.current ||
      document.hidden ||
      revoked.current
    )
      return;
    const n = begin("Checking private plan status…");
    clear();
    if (reviewMatches(record, reply)) record.confirmed = true;
    if (!record.confirmed) {
      try {
        const receipt = await read(
          path + "/receipt/" + record.operation,
          undefined,
          record,
          n,
        );
        if (reviewMatches(record, receipt)) record.confirmed = true;
      } catch {
        /* A negative or failed status read is not proof that the save failed. */
      }
    }
    if (!valid(n)) return;
    if (record.confirmed) draft.current = null;
    finish({
      confirmed: !!record.confirmed,
      ref: record.ref,
      count: record.count,
    });
    wait("");
  }
  async function submit() {
    if (!batch || writing.current || attempt.current || document.hidden) return;
    if (remaining(detail, batch) <= 0) return load(changed);
    const { summary, ...proof } = batch;
    const record = {
      ref: proof.ref,
      operation: proof.operation,
      revision: proof.revision,
      count: proof.slots.length,
    };
    attempt.current = record;
    writing.current = true;
    const n = begin("Saving a private plan…");
    let reply;
    try {
      reply = await read(path, { ...proof, confirm: true }, record, n);
    } catch {
      /* Only a matching receipt can establish a successful save. */
    } finally {
      writing.current = false;
    }
    if (
      active.current &&
      !revoked.current &&
      !document.hidden &&
      attempt.current === record
    )
      status(reply);
  }
  async function handoff(item) {
    if (!detail || document.hidden) return;
    const { row } = detail;
    if (!discard()) return;
    const n = begin("Checking workspace and approved version…");
    try {
      let id = roster.find((c) => c.healthRef === row.ref)?.id,
        latest;
      if (!id) {
        latest = await read("/api/clients");
        if (!valid(n)) return;
        id = latest.clients.find((c) => c.healthRef === row.ref)?.id;
      }
      if (!id) throw Error();
      const { client, selection } = await read(
        "/api/client/" +
          encodeURIComponent(id) +
          "?timing=" +
          row.context +
          (item ? "&item=" + item.key : ""),
      );
      if (!valid(n)) return;
      if (
        !same(row, selection) ||
        client.id !== id ||
        client.calendarCheck ||
        remaining(detail) <= 0
      )
        return load(changed);
      const draft = item ? timingPost(item, selection, client) : null;
      open(
        client,
        "Approvals",
        "Approved",
        { ...view, target: row.ref, spot: null },
        latest,
        draft,
      );
    } catch (e) {
      if (valid(n))
        return load(
          e.status === 409
            ? changed
            : "Couldn’t verify this workspace. Check the saved plan.",
        );
    } finally {
      if (valid(n)) wait("");
    }
  }
  useEffect(() => {
    active.current = true;
    function visibility() {
      ++run.current;
      hide(document.hidden);
      clear();
      if (document.hidden) return;
      if (writing.current) wait("Checking private plan status…");
      else if (attempt.current) status();
      else load();
    }
    if (!document.hidden) load("", resume.target, resume.spot);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      active.current = false;
      ++run.current;
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    const warn = (e) => {
      if (draft.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  useEffect(() => {
    if (hidden || busy || !data || !active.current) return;
    const n = run.current;
    const next = data.rows.reduce(
      (end, r) => Math.min(end, r.deadline ?? Infinity),
      Infinity,
    );
    const delay = next - data.checkedAt - (performance.now() - data.start);
    const refresh = async () => {
      if (!valid(n)) return;
      const id = ++run.current,
        start = performance.now();
      try {
        const fresh = await read(path);
        if (!valid(id)) return;
        if (!Array.isArray(fresh.rows)) throw Error();
        list({ ...fresh, start });
        fail("");
      } catch {
        if (valid(id)) {
          list(null);
          fail("Couldn’t verify scheduling work. Refresh to continue.");
        }
      }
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
  }, [hidden, busy, data]);
  useEffect(() => {
    if (hidden || busy || !detail) return;
    const n = run.current;
    const delay = remaining(detail, batch);
    const timer = setTimeout(
      () => {
        if (valid(n))
          load(
            "Planning window changed or preview expired. Check the calendar again.",
          );
      },
      Math.max(0, delay),
    );
    return () => clearTimeout(timer);
  }, [detail, batch, busy, hidden]);
  useEffect(() => {
    if (hidden || busy || !body.current) return;
    const number = message.match(/^Post (\d+):/)?.[1];
    const input =
      number && body.current.querySelector('[data-number="' + number + '"]');
    if (input) {
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: "nearest" });
      return;
    }
    if (body.current.contains(document.activeElement)) return;
    body.current.focus({ preventScroll: true });
    body.current.closest(".modal").scrollTop = 0;
  }, [hidden, busy, batch, saved, result]);
  const clients = () => {
    if (discard()) load();
  };
  return (
    <Modal
      title="Scheduling center"
      wide
      locked={writing.current}
      close={dismiss}
    >
      <div
        className="prepBody approvalCenter timingCenter"
        tabIndex={-1}
        ref={body}
      >
        {hidden ? (
          <p>Planning details hidden. Return to check access.</p>
        ) : busy ? (
          <p role="status">{busy}</p>
        ) : (
          <>
            {message && <p role="alert">{message}</p>}
            {result ? (
              <>
                <div role="status">
                  <h3>
                    {result.confirmed
                      ? "Private plan saved"
                      : "Save not confirmed"}
                  </h3>
                  <p>
                    {result.confirmed
                      ? result.count +
                        (result.count === 1 ? " post time" : " post times") +
                        " recorded. No posts or approvals changed. Nothing was scheduled."
                      : "Check saved status or reopen this client before attempting another plan. No write was retried."}
                  </p>
                </div>
                <div className="prepFoot">
                  <button className="btn" onClick={clients}>
                    Back to clients
                  </button>
                  {result.confirmed ? (
                    <button
                      className="btn primary"
                      onClick={() => load("", result.ref)}
                    >
                      View latest plan
                    </button>
                  ) : (
                    <>
                      <button className="text" onClick={() => load()}>
                        Check unsaved times
                      </button>
                      <button className="btn primary" onClick={() => status()}>
                        Check saved status
                      </button>
                    </>
                  )}
                </div>
              </>
            ) : batch ? (
              <PlanSheet
                key={batch.operation}
                summary={batch.summary}
                onRevoked={deny}
                submit={submit}
                back={() => preview(null)}
              />
            ) : detail && saved ? (
              <PlanSheet
                key="saved"
                focus={detail.focus}
                saved
                summary={{
                  ...detail.row,
                  items: detail.saved,
                  days: detail.days,
                  configured: detail.configured,
                }}
                onRevoked={deny}
                back={clients}
                open={handoff}
                edit={() => {
                  change(asSelection(detail.saved));
                  showSaved(false);
                }}
              />
            ) : detail ? (
              <Planner
                {...{ detail, selection, change }}
                back={clients}
                open={handoff}
                saved={() => {
                  if (discard()) {
                    setSelection(empty());
                    showSaved(true);
                  }
                }}
                preview={prepare}
              />
            ) : data ? (
              <TimingRoster
                {...{ data, view, update, previous, work }}
                reload={clients}
                select={choose}
              />
            ) : (
              <div className="prepFoot">
                <button className="btn" onClick={() => load()}>
                  Retry
                </button>
                {draft.current && (
                  <button className="text" onClick={clients}>
                    Discard unsaved times
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
