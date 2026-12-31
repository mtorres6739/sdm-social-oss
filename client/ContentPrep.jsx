import React, { useEffect, useRef, useState } from "react";
import { ChevronRight, Check, Search } from "lucide-react";
import BatchEditor from "./BatchEditor.jsx";
import { copyRows } from "./editorial.js";
import "./content-prep.css";

const path = "/api/agency/content-prep";
const plural = (n, unit) => n + " " + unit + (n === 1 ? "" : "s");
const monthName = (month) =>
  new Date(month + "-01T12:00Z").toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const filters = {
  ready: "Ready",
  setup: "Check brand",
  paused: "Paused",
  covered: "Target met",
  inputs: "Input gaps",
  selected: "Selected",
};
const stale =
  "This preview changed or expired. Check the current list before preparing drafts.";
function Choices({
  rows,
  target,
  setTarget,
  selected,
  setSelected,
  inspect,
  open,
  loading,
}) {
  const [filter, filterBy] = useState("ready"),
    [search, query] = useState(""),
    [limit, show] = useState(8);
  const group = (key) =>
    rows.filter((r) =>
      key === "selected"
        ? selected.includes(r.ref)
        : key === "inputs"
          ? r.missing?.length || r.emptyLibrary
          : r.state === key,
    );
  const matching = (key) =>
    group(key).filter((r) =>
      r.name.toLowerCase().includes(search.trim().toLowerCase()),
    );
  const choices = matching(filter);
  const total = group("selected").reduce((n, r) => n + r.count, 0);
  const select = (ref, checked) =>
    setSelected((old) =>
      checked ? [...old, ref] : old.filter((k) => k !== ref),
    );
  return (
    <>
      <div className="prepIntro">
        <div>
          <h3>Plan next month</h3>
          <p>
            Local templates use saved services. No AI calls or media generation.
          </p>
        </div>
        <label>
          Monthly target
          <select
            value={target}
            onChange={(e) => setTarget(Number(e.target.value))}
          >
            {[4, 8, 12].map((n) => (
              <option key={n} value={n}>
                {n} posts
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="prepTabs" role="group" aria-label="Content readiness">
        {Object.entries(filters).map(([key, label]) => (
          <button
            type="button"
            key={key}
            aria-pressed={filter === key}
            onClick={() => {
              filterBy(key);
              show(8);
            }}
          >
            {label} <b>{matching(key).length}</b>
          </button>
        ))}
      </div>
      <div className="prepSearch">
        <label className="search">
          <Search />
          <input
            type="search"
            aria-label="Find a client to prepare"
            placeholder="Find a client…"
            value={search}
            onChange={(e) => {
              query(e.target.value);
              show(8);
            }}
          />
        </label>
        <small>
          {filter === "inputs"
            ? "Missing inputs across unpaused clients"
            : "Mon, Wed, Fri · 9 AM client time"}
        </small>
      </div>
      <div
        className="prepList"
        key={filter + ":" + search}
        role="region"
        tabIndex={0}
        aria-label="Client readiness"
      >
        {!choices.length && <p role="status">No clients in this view.</p>}
        {choices.slice(0, limit).map((r) => {
          if (filter === "inputs")
            return (
              <div key={r.ref} className="prepRow prepInputs">
                <span>
                  <strong>{r.name}</strong>
                  {r.missing.length > 0 && (
                    <small>Missing: {r.missing.join(", ")}</small>
                  )}
                  {r.emptyLibrary && <small>No saved library uploads</small>}
                </span>
                <div>
                  {r.missing.length > 0 && (
                    <button
                      className="text"
                      aria-label={"Brand profile for " + r.name}
                      onClick={() => open(r, "Brand profile")}
                    >
                      Brand profile <ChevronRight size={14} />
                    </button>
                  )}
                  {r.emptyLibrary && (
                    <button
                      className="text"
                      aria-label={"Media library for " + r.name}
                      onClick={() => open(r, "Media library")}
                    >
                      Media library <ChevronRight size={14} />
                    </button>
                  )}
                </div>
              </div>
            );
          const chosen = selected.includes(r.ref);
          const content = (
            <>
              <span>
                <strong>{r.name}</strong>
                <small>
                  {r.month && monthName(r.month) + " · "}
                  {r.state === "ready"
                    ? r.existing + " of " + target + " posts planned"
                    : r.reason}
                </small>
              </span>
              {r.state === "ready" ? (
                <b>+{plural(r.count, "draft")}</b>
              ) : (
                r.state === "setup" && (
                  <button
                    className="text"
                    onClick={() => open(r, "Brand profile")}
                  >
                    Brand profile <ChevronRight size={14} />
                  </button>
                )
              )}
            </>
          );
          return r.state === "ready" ? (
            <label className="prepRow" key={r.ref}>
              <input
                type="checkbox"
                checked={chosen}
                disabled={!chosen && selected.length >= 10}
                onChange={(e) => select(r.ref, e.target.checked)}
              />
              {content}
            </label>
          ) : (
            <div className="prepRow" key={r.ref}>
              {content}
            </div>
          );
        })}
        {limit < choices.length && (
          <button className="text" onClick={() => show((v) => v + 8)}>
            Show more clients ({choices.length - limit})
          </button>
        )}
      </div>
      <div className="prepFoot">
        <div aria-live="polite">
          <strong>{selected.length} of 10 clients selected</strong>
          <small>
            {selected.length
              ? plural(total, "draft") + " across all filters"
              : "Choose clients to preview"}
          </small>
        </div>
        {selected.length > 0 && (
          <button className="text" onClick={() => setSelected([])}>
            Clear
          </button>
        )}
        <button
          className="btn primary"
          disabled={!selected.length || loading}
          onClick={inspect}
        >
          Preview drafts <ChevronRight size={15} />
        </button>
      </div>
    </>
  );
}
export default function ContentPrep({
  endingSession,
  Modal,
  request,
  onRevoked,
  refresh,
  close,
  open,
  roster,
  resume,
}) {
  const [target, choose] = useState(resume?.target ?? 4),
    [selected, setSelected] = useState(resume?.selected ?? []),
    [rows, list] = useState(null);
  const [batch, preview] = useState(null),
    [index, jump] = useState(0),
    [pending, wait] = useState("Checking saved content…"),
    [error, fail] = useState("");
  const [result, finish] = useState(null),
    [hidden, hide] = useState(document.hidden),
    [locked, lock] = useState(false);
  const chosenTarget = useRef(target),
    memory = useRef(null);
  const [discard, ask] = useState(""),
    [paused, pause] = useState(false);
  const active = useRef(0),
    writing = useRef(false),
    attempt = useRef(null),
    body = useRef(null);
  const valid = (n) => active.current === n && !document.hidden;
  const denied = (e) => {
    if (e.status === 401 || e.status === 403) {
      onRevoked();
      return true;
    }
    return false;
  };
  function leave(action, force = false) {
    if (writing.current || locked) return;
    if (!force && memory.current?.dirty) {
      if (discard) {
        keepEditing();
        return;
      }
      ++active.current;
      wait("");
      jump(memory.current.index);
      ask(action);
      return;
    }
    memory.current = null;
    ask("");
    ++active.current;
    if (action === "close") close();
    else load(target, true);
  }
  function keepEditing() {
    ask("");
    if (!batch && !document.hidden && !paused && !attempt.current) inspect();
  }
  const dismiss = () => leave("close");
  async function load(value, keep = false, message = "") {
    const n = ++active.current;
    memory.current = null;
    pause(false);
    ask("");
    chosenTarget.current = value;
    choose(value);
    preview(null);
    jump(0);
    list(null);
    fail("");
    finish(null);
    wait("Checking saved content…");
    if (!keep) setSelected([]);
    try {
      const data = await request(path + "?target=" + value);
      if (!valid(n)) return;
      if (keep)
        setSelected((old) =>
          old.filter((k) =>
            data.rows.some((r) => r.ref === k && r.state === "ready"),
          ),
        );
      list(data.rows);
      fail(message);
    } catch (e) {
      if (!denied(e) && valid(n)) fail("Couldn’t check saved content.");
    } finally {
      if (valid(n)) wait("");
    }
  }
  async function inspect() {
    const n = ++active.current;
    const previous = memory.current;
    const refs = previous?.refs || selected;
    const value = previous?.target || target;
    fail("");
    wait(
      previous
        ? "Rechecking access and draft inputs…"
        : "Preparing local drafts…",
    );
    try {
      const data = await request(
        path + "/preview?edit=1&target=" + value + "&refs=" + refs.join(","),
      );
      if (!valid(n)) return;
      if (
        !data.context ||
        JSON.stringify(data.plans.map((r) => r.ref)) !== JSON.stringify(refs) ||
        data.target !== value
      )
        throw Error();
      if (previous && previous.context !== data.context)
        throw Object.assign(Error(), { status: 409 });
      if (attempt.current) {
        const { operation } = attempt.current;
        const receipt = await request(path + "/receipt/" + operation);
        if (!valid(n)) return;
        if (receipt.saved === true) return reconcile(receipt);
        if (receipt.operation !== operation || receipt.saved !== false)
          throw Error();
        // A receipt can lag an in-flight commit. Never offer another save
        // without a fresh proposal and another explicit human decision.
        attempt.current = null;
        finish(null);
        previous.index = 0;
        previous.uncertain = true;
      }
      memory.current = previous || {
        refs,
        target: value,
        context: data.context,
        index: 0,
        copy: copyRows(data.plans),
        dirty: false,
      };
      preview(data);
      jump(memory.current.index);
      pause(false);
      if (previous)
        fail(
          previous.uncertain
            ? "No receipt found yet. The earlier save may still complete. Check each client again before deciding whether to save."
            : "Your edits were restored. Check the batch again before saving.",
        );
    } catch (e) {
      if (denied(e) || !valid(n)) return;
      if (previous) {
        preview(null);
        pause(!attempt.current);
        fail(
          e.status === 409
            ? "The saved workspace changed. Edits are hidden and cannot be applied to different inputs."
            : "Couldn’t verify saved inputs. Your edits are held in this tab.",
        );
      } else
        load(
          value,
          true,
          e.status === 409
            ? stale
            : "Couldn’t prepare this batch. Check the list and try again.",
        );
    } finally {
      if (valid(n)) wait("");
    }
  }
  // A lost or unreadable reply is not permission to write a second time.
  // Reconcile by operation, then refresh the workspace behind the dialog.
  async function reconcile(reply) {
    const n = ++active.current;
    lock(true);
    fail("");
    preview(null);
    wait("Checking saved drafts…");
    const record = attempt.current;
    const { operation, count, clients } = record;
    const matches = (v) =>
      v?.saved === true &&
      v.operation === operation &&
      v.edition === record.edition &&
      v.total === count &&
      v.clients === clients;
    let verified = matches(reply);
    if (verified) record.confirmed = true;
    if (!valid(n)) return;
    if (!verified) {
      try {
        verified = matches(await request(path + "/receipt/" + operation));
        if (verified) record.confirmed = true;
      } catch (e) {
        if (denied(e)) return;
      }
    }
    if (!valid(n)) return;
    if (record.confirmed) memory.current = null;
    const refreshed = await refresh(() => valid(n));
    if (!valid(n)) return;
    finish({
      confirmed: record.confirmed,
      verified,
      count,
      clients,
      refreshed,
      conflict: record.conflict,
    });
    wait("");
    lock(!refreshed);
  }
  async function commit({ copy, review, edition }) {
    if (writing.current || document.hidden || !batch || attempt.current) return;
    const { plans, context, ...proof } = batch;
    if (!review || !edition || copy !== memory.current?.copy) return;
    if (proof.expires <= Date.now()) return inspect();
    writing.current = true;
    lock(true);
    wait("Saving drafts…");
    fail("");
    attempt.current = {
      operation: proof.operation,
      edition,
      count: plans.reduce((n, x) => n + x.count, 0),
      clients: plans.length,
      plans: plans.map(({ name, ref, month }) => ({ name, ref, month })),
    };
    let reply;
    try {
      reply = await request(path, { ...proof, copy, review, confirm: true });
    } catch (e) {
      if (denied(e)) return;
      // Even 409 can mean this exact operation was already committed.
      attempt.current.conflict = e.status === 409;
    } finally {
      writing.current = false;
    }
    reconcile(reply);
  }
  async function navigate(row, page) {
    const n = ++active.current;
    const id = roster.find((x) => x.healthRef === row.ref)?.id;
    fail("");
    wait("Checking workspace…");
    try {
      if (!id) throw Error();
      const data = await request(
        "/api/client/" + encodeURIComponent(id) + "?command=" + row.ref,
      );
      if (!valid(n)) return;
      if (
        data.row?.id !== row.ref ||
        data.row?.name !== row.name ||
        !data.row?.summary ||
        data.client?.id !== id ||
        data.client.calendarCheck
      )
        throw Error();
      open(data.client, page, attempt.current ? null : { target, selected });
    } catch (e) {
      if (!denied(e) && valid(n))
        fail("Workspace changed. Close this view and check the dashboard.");
    } finally {
      if (valid(n)) wait("");
    }
  }
  useEffect(() => {
    const visibility = () => {
      ++active.current;
      hide(document.hidden);
      if (document.hidden) {
        ask("");
        list(null);
        preview(null);
        finish(null);
        fail("");
      } else if (!writing.current) {
        if (attempt.current) reconcile();
        else if (memory.current?.dirty) inspect();
        else load(chosenTarget.current, true);
      }
    };
    document.addEventListener("visibilitychange", visibility);
    if (!document.hidden && !attempt.current) load(target, true);
    return () => {
      ++active.current;
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    const guard = (e) => {
      if (!endingSession.current && memory.current?.dirty) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, []);
  useEffect(() => {
    if (hidden || pending) return;
    if (document.activeElement?.tagName === "TEXTAREA") return;
    body.current?.focus({ preventScroll: true });
    const pane = body.current?.closest(".modal");
    if (pane) pane.scrollTop = 0;
  }, [pending, hidden, index, batch, discard]);
  return (
    <Modal wide title="Content prep" close={dismiss} locked={locked}>
      <div tabIndex={-1} className="prepBody" ref={body}>
        {hidden ? (
          <p role="status">Content hidden. Return to check access.</p>
        ) : (
          <>
            {error && <p role="alert">{error}</p>}
            {discard ? (
              <>
                <p role="alert">
                  Discard your caption edits?{" "}
                  {attempt.current || memory.current?.uncertain
                    ? "This won’t cancel any earlier save."
                    : "No drafts have been saved."}
                </p>
                <div className="prepFoot">
                  <button className="btn" onClick={keepEditing}>
                    {attempt.current || paused ? "Go back" : "Keep editing"}
                  </button>
                  <button
                    className="btn primary"
                    onClick={() => leave(discard, true)}
                  >
                    Discard edits
                  </button>
                </div>
              </>
            ) : pending ? (
              <p role="status">{pending}</p>
            ) : paused ? (
              <div className="prepFoot">
                <button className="btn" onClick={inspect}>
                  Retry access check
                </button>
                <button className="text" onClick={() => leave("selection")}>
                  Change clients
                </button>
              </div>
            ) : result ? (
              <>
                <div role="status" className="prepResult">
                  <h3>
                    {result.confirmed ? (
                      <>
                        <Check size={18} /> {plural(result.count, "draft")}{" "}
                        saved for {plural(result.clients, "client")}
                      </>
                    ) : (
                      "Save not confirmed"
                    )}
                  </h3>
                  <p>
                    {result.confirmed
                      ? result.verified
                        ? "Edit the copy and choose accounts before sending for review. Nothing was scheduled."
                        : "The save was confirmed earlier. We couldn’t recheck its receipt. Check All posts before preparing another batch."
                      : result.conflict
                        ? "The batch changed or expired. Check saved status or inspect the calendars before previewing again."
                        : "Check saved status or inspect the calendars before starting another batch. The save was not retried."}
                  </p>
                </div>
                {!result.refreshed ? (
                  <>
                    <p role="alert">
                      Couldn’t refresh the workspace. Check again without
                      resubmitting the batch.
                    </p>
                    <button className="btn primary" onClick={() => reconcile()}>
                      Retry status and workspace check
                    </button>
                    {!memory.current?.dirty && (
                      <button
                        className="text"
                        onClick={() => location.reload()}
                      >
                        Reload workspace
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    {result.verified ? (
                      <div
                        className="prepList"
                        tabIndex={0}
                        role="region"
                        aria-label="Saved batch"
                      >
                        {attempt.current.plans.map((r) => (
                          <div className="prepRow" key={r.ref}>
                            <span>
                              <strong>{r.name}</strong>
                              <small>{monthName(r.month)}</small>
                            </span>
                            <button
                              className="text"
                              onClick={() => navigate(r, "All posts")}
                            >
                              Open drafts <ChevronRight size={15} />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <button className="btn" onClick={() => reconcile()}>
                        Check saved status
                      </button>
                    )}
                    <div className="prepFoot">
                      <button className="btn" onClick={dismiss}>
                        Done
                      </button>
                      {!result.confirmed && memory.current?.dirty && (
                        <button className="text" onClick={inspect}>
                          Check for recoverable edits
                        </button>
                      )}
                      {result.confirmed && (
                        <button
                          className="btn primary"
                          onClick={() => {
                            attempt.current = null;
                            load(target);
                          }}
                        >
                          Prepare another batch
                        </button>
                      )}
                    </div>
                  </>
                )}
              </>
            ) : batch ? (
              <BatchEditor
                key={batch.operation}
                {...{ batch, index, jump, commit, request, onRevoked, memory }}
                clearNotice={() => {
                  if (!memory.current?.uncertain) fail("");
                }}
                renew={inspect}
                start={() => leave("selection")}
              />
            ) : rows ? (
              <Choices
                {...{
                  rows,
                  target,
                  selected,
                  setSelected,
                  inspect,
                  loading: !!pending,
                }}
                setTarget={(value) => load(value, true)}
                open={navigate}
              />
            ) : (
              <button className="btn" onClick={() => load(target, true)}>
                Retry
              </button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
