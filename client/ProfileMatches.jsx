import React, { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronLeft, RefreshCw } from "lucide-react";
import "./profile-matches.css";
import SyncImpact from "./SyncImpact.jsx";
import { simpleMatch, verificationOutcome } from "./verification.js";
import { MatchSummary, MatchResult } from "./MatchSummary.jsx";

function MatchForm({
  id,
  request,
  connected,
  networkName,
  onStart,
  batch,
  advance,
  onFinish,
  openCalendar,
  settings,
  close,
  onRevoked,
  Modal,
}) {
  const [data, setData] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [choices, setChoices] = useState([]);
  const [step, setStep] = useState("load");
  const [attempt, setAttempt] = useState(0);
  const [retire, setRetire] = useState(false);
  const heading = useRef(null);
  const saving = useRef(false);
  const url = "/api/agency/profile-matches/" + encodeURIComponent(id);
  useEffect(() => {
    let active = true;
    setData(null);
    setChoices([]);
    setStep("load");
    setRetire(false);
    setError("");
    request(url)
      .then((v) => {
        if (!active) return;
        if (
          batch &&
          (v.state !== "review" ||
            JSON.stringify(v.workspaces.map((w) => w.id).sort()) !==
              JSON.stringify(batch.groups[batch.index]))
        ) {
          setError(
            "This group changed. Skip it or close and check account health again.",
          );
          setStep("conflict");
          return;
        }
        setData(v);
        if (v.state === "review" && simpleMatch(v)) {
          setChoices(v.profiles.map(() => v.workspaces[0].id));
          setStep("review");
        } else setStep(v.state !== "review" && !v.problem ? "saved" : "choose");
      })
      .catch((e) => {
        if (e.status === 403 || e.status === 401) return onRevoked();
        if (!active) return;
        setError(e.message);
        setStep("error");
      });
    return () => {
      active = false;
    };
  }, [url, attempt]);
  useEffect(() => {
    if (heading.current) {
      heading.current.focus();
      heading.current.closest(".modal").scrollTop = 0;
    }
  }, [step]);
  const leave = () => {
    if (
      !saving.current &&
      ((step === "review" && simpleMatch(data)) ||
        (!choices.some(Boolean) && !retire) ||
        window.confirm("Discard these unsaved profile choices?"))
    )
      close();
  };
  const review = step === "review";
  const saved = step === "saved" || step === "details";
  const conflict = step === "conflict";
  const choose = step === "choose";
  const selecting = review || choose;
  const pairs = data?.profiles.map((p, i) => ({
    profile: p.id,
    workspace: selecting
      ? choices[i]
      : data.pairs.find((x) => x.profile === p.id)?.workspace,
  }));
  const ready =
    pairs?.length &&
    pairs.every((p) => p.workspace) &&
    ((!data.missing?.length && !data.former?.length) || retire);
  async function submit() {
    if (saving.current || !review || !ready) return;
    saving.current = true;
    onStart();
    setStep("saving");
    setError("");
    try {
      const updated = await request(url, {
        confirm: true,
        revision: data.revision,
        pairs,
        ...(retire ? { retire: data.missing, retireOwners: data.former } : {}),
      });
      setChoices([]);
      setRetire(false);
      setData(updated);
      const refreshed = await onFinish();
      if (!refreshed)
        return setResult({
          state: "saved",
          name: updated.workspaces.find((w) => w.id === id)?.name,
          refreshFailed: true,
        });
      if (batch) return advance();
      setStep("saved");
    } catch (e) {
      if (e.status === 403 || e.status === 401) return onRevoked();
      if (!(await onFinish()))
        return setResult({ state: "unknown", refreshFailed: true });
      if (
        batch &&
        (!e.status || e.status >= 500 || (e.status >= 200 && e.status < 300))
      ) {
        try {
          const current = await request(url);
          if (
            current.state === "pending" &&
            !current.problem &&
            JSON.stringify(current.workspaces.map((w) => w.id).sort()) ===
              JSON.stringify(batch.groups[batch.index]) &&
            current.pairs.length === pairs.length &&
            pairs.every((p) =>
              current.pairs.some(
                (x) => x.profile === p.profile && x.workspace === p.workspace,
              ),
            )
          )
            return advance();
        } catch (check) {
          if (check.status === 401 || check.status === 403) return onRevoked();
        }
        setError(
          "Couldn’t confirm the save. Check saved groups before retrying. Nothing was retried.",
        );
      } else setError(e.message);
      setStep("conflict");
    } finally {
      saving.current = false;
    }
  }
  const pending = data?.state === "pending";
  const reload = () => {
    setResult(null);
    setStep("load");
    setAttempt((a) => a + 1);
  };
  async function checkResult(reason) {
    const refreshed = await onFinish();
    let state = "unknown";
    try {
      const fresh = await request(url);
      state = verificationOutcome(data, fresh, id);
    } catch (e) {
      if (e.status === 401 || e.status === 403) return onRevoked();
    }
    const name = data.workspaces.find((w) => w.id === id)?.name;
    setResult({ state, name, reason, refreshFailed: !refreshed });
  }
  if (result)
    return (
      <MatchResult
        result={result}
        settings={settings}
        Modal={Modal}
        close={close}
        reload={reload}
        open={() => openCalendar(id)}
      />
    );
  if (step === "saved" && pending && connected && !data.problem)
    return (
      <SyncImpact
        Modal={Modal}
        request={request}
        close={close}
        onRevoked={onRevoked}
        verification={{
          match: { id, revision: data.revision },
          start: onStart,
          settings,
          reload,
        }}
        onSynced={checkResult}
      >
        <MatchSummary data={data} id={id} networkName={networkName} />
        <button
          className="text matchDetails"
          onClick={() => setStep("details")}
        >
          Review or change assignments
        </button>
      </SyncImpact>
    );
  const simple = review && simpleMatch(data);
  return (
    <Modal
      title={
        batch
          ? "Review group " + (batch.index + 1) + " of " + batch.groups.length
          : "Match posting profiles"
      }
      close={leave}
      wide={!simple}
      locked={step === "saving"}
    >
      <div className="matchPanel">
        {step === "load" && (
          <p role="status">Checking workspaces and posting profiles…</p>
        )}
        {error && (
          <div role="alert" className="matchCaution">
            {error}
          </div>
        )}
        {batch && step !== "saving" && (
          <div className="between">
            <p>Save choices now. Verify all saved groups together afterward.</p>
            <button
              className="btn"
              onClick={() => {
                if (
                  !saving.current &&
                  (simple ||
                    (!choices.some(Boolean) && !retire) ||
                    window.confirm(
                      "Skip this group and discard your unsaved choices?",
                    ))
                )
                  advance();
              }}
            >
              Skip group
            </button>
          </div>
        )}
        {(conflict || step === "error") && (
          <button className="btn" onClick={() => setAttempt((a) => a + 1)}>
            <RefreshCw />
            Reload matches
          </button>
        )}
        {data && !conflict && (
          <>
            <h3 tabIndex={-1} ref={heading}>
              {saved
                ? pending
                  ? "Your assignments are saved"
                  : "Confirmed matches"
                : review
                  ? simple
                    ? "Keep these profiles with " +
                      data.workspaces[0].name +
                      "?"
                    : "Review the assignments"
                  : step === "saving"
                    ? "Saving choices…"
                    : "Which client owns each profile?"}
            </h3>
            <p>
              {saved
                ? pending
                  ? connected
                    ? "Review the saved assignments, then continue to verification."
                    : "Connect Zernio in Settings to verify these assignments. No need to choose them again."
                  : "These matches were checked against the last posts sync. Changes require another sync."
                : review
                  ? simple
                    ? "These profiles are already grouped together. Confirm only if you recognize the accounts."
                    : "Check the account names and workspace IDs. A similar business name does not establish ownership."
                  : "Use the workspace and profile IDs to verify each match. Leave without saving if you’re unsure."}
            </p>
            {data.problem && (
              <p role="alert" className="matchCaution">
                {data.problem}
              </p>
            )}
            {!!data.outstanding?.length && (
              <div className="matchCaution" role="status">
                Open Zernio invitations for {data.outstanding.join(", ")} must
                expire or be revoked in Zernio. Sync accounts and posts again to
                verify. Saving here cannot cancel those invitations.
              </div>
            )}
            {simple && (
              <div className="verifyList">
                {data.profiles.map((p) => (
                  <div key={p.id}>
                    <strong>{p.name || "Posting profile"}</strong>
                    {p.accounts.length ? (
                      p.accounts.map((a) => (
                        <small key={a.id}>
                          {networkName(a.platform)} ·{" "}
                          {a.displayName || a.username || a.id}
                          {a.username && a.username !== a.displayName
                            ? " (" + a.username + ")"
                            : ""}
                        </small>
                      ))
                    ) : (
                      <small>No linked accounts</small>
                    )}
                  </div>
                ))}
              </div>
            )}
            <details className="matchRecords" key={step} open={!simple}>
              <summary>Workspace and profile details</summary>
              <div className="matchSpaces">
                {data.workspaces.map((w) => {
                  const destination = new Set(
                    data.profiles.flatMap((p, i) =>
                      pairs[i]?.workspace === w.id
                        ? p.accounts.map((a) => a.id)
                        : [],
                    ),
                  );
                  const lost = w.accountsInUse.filter((ids) =>
                    ids.some((a) => !destination.has(a)),
                  ).length;
                  const assigned = pairs.filter(
                    (x) => x.workspace === w.id,
                  ).length;
                  return (
                    <section key={w.id}>
                      <h4>{w.name}</h4>
                      <code>{w.id}</code>
                      {data.former?.includes(w.id) && (
                        <strong>Former owner · cannot receive profiles</strong>
                      )}
                      <p>{[w.website, w.zone].filter(Boolean).join(" · ")}</p>
                      <small>
                        {w.drafts} local {w.drafts === 1 ? "post" : "posts"} ·{" "}
                        {w.links} {w.links === 1 ? "link" : "links"} on file
                      </small>
                      {(review || saved) && (
                        <strong>
                          {assigned
                            ? assigned + " assigned"
                            : "Unassigned · stays paused"}
                        </strong>
                      )}
                      {(review || (pending && saved)) && lost > 0 && (
                        <p className="matchLost">
                          {lost} local {lost === 1 ? "post" : "posts"} will
                          return to Draft without destinations.
                        </p>
                      )}
                    </section>
                  );
                })}
              </div>
              {data.profiles.map((p, i) => {
                const previous = p.previousOwner || p.owner;
                const target = data.workspaces.find(
                  (w) => w.id === pairs[i]?.workspace,
                );
                return (
                  <section className="matchProfile" key={p.id + ":" + i}>
                    <div>
                      <h4>{p.name || "Zernio profile"}</h4>
                      <code>{p.id}</code>
                      <p>
                        On file:{" "}
                        {data.workspaces.find((w) => w.id === previous)?.name} ·{" "}
                        {previous}
                      </p>
                      {p.owner !== previous && (
                        <p>Latest import: {p.owner} · not verified</p>
                      )}
                      {p.accounts.map((a) => (
                        <p key={a.id}>
                          {networkName(a.platform)} ·{" "}
                          {a.displayName || a.username || a.id}{" "}
                          {a.username && a.username !== a.displayName
                            ? "(" + a.username + ")"
                            : ""}{" "}
                          · {a.status || "Unknown"}
                        </p>
                      ))}
                      {!p.accounts.length && <p>No linked accounts on file</p>}
                    </div>
                    {choose && !data.problem ? (
                      <label>
                        Workspace for profile {i + 1}
                        <select
                          value={choices[i] || ""}
                          onChange={(e) => {
                            const next = [...choices];
                            next[i] = e.target.value;
                            setChoices(next);
                          }}
                        >
                          <option value="">Choose workspace…</option>
                          {data.workspaces
                            .filter((w) => !data.former?.includes(w.id))
                            .map((w) => (
                              <option key={w.id} value={w.id}>
                                {w.id.slice(-10)} · {w.name}
                              </option>
                            ))}
                        </select>
                        {target && (
                          <code>
                            {target.name} · {target.id}
                          </code>
                        )}
                      </label>
                    ) : (
                      target && (
                        <div className="matchDestination">
                          <ArrowRight size={17} />
                          <div>
                            <strong
                              className={
                                target.id !== previous ? "matchLost" : ""
                              }
                            >
                              {target.id === previous
                                ? "Keep assignment"
                                : "Transfer to"}
                            </strong>
                            <h4>{target.name}</h4>
                            <code>{target.id}</code>
                          </div>
                        </div>
                      )
                    )}
                  </section>
                );
              })}
            </details>
            {review && (
              <div className="matchCaution">
                {simple ? (
                  <>
                    Saving revokes existing sharing links and clears saved
                    connection URLs. Your local posts, media and branding stay
                    here.
                  </>
                ) : (
                  <>
                    <strong>
                      Saving revokes existing sharing and clears saved
                      connection URLs for every workspace above.
                    </strong>{" "}
                    It does not contact a provider. The next explicit posts sync
                    checks remote history and open invitations. Revoke old
                    provider invitations in Zernio or wait for expiry. Local
                    posts, media and branding stay with their workspace. Check
                    any drafts that lose destinations before requesting approval
                    again.
                  </>
                )}
              </div>
            )}
            {(!!data.missing?.length || !!data.former?.length) &&
              selecting &&
              !data.problem && (
                <div className="matchCaution">
                  <label className="inline">
                    <input
                      type="checkbox"
                      checked={retire}
                      disabled={!choose}
                      onChange={(e) => setRetire(e.target.checked)}
                    />
                    <span>
                      {!!data.missing?.length && (
                        <>
                          Retire missing profiles: {data.missing.join(", ")}
                          .{" "}
                        </>
                      )}
                      {!!data.former?.length && (
                        <>
                          Retire former owners: {data.former.join(", ")}. Their
                          local work stays paused.{" "}
                        </>
                      )}
                      Returning IDs require review.
                    </span>
                  </label>
                </div>
              )}
            <div className="matchControls">
              {choose && (
                <button className="btn" onClick={leave}>
                  Leave unresolved
                </button>
              )}
              {choose && !data.problem && (
                <button
                  className="btn primary"
                  disabled={!ready}
                  onClick={() => setStep("review")}
                >
                  Review matches
                  <ArrowRight />
                </button>
              )}
              {review && (
                <>
                  <button
                    className="btn"
                    onClick={simple ? leave : () => setStep("choose")}
                  >
                    {!simple && <ChevronLeft />}
                    {simple ? "Not now" : "Back"}
                  </button>
                  <button className="btn primary" onClick={submit}>
                    <Check />
                    {batch
                      ? batch.index + 1 === batch.groups.length
                        ? "Save & finish review"
                        : "Save & next"
                      : simple
                        ? "Confirm profiles"
                        : "Confirm and save"}
                  </button>
                </>
              )}
              {saved && !data.problem && (
                <button
                  className="btn"
                  onClick={() => {
                    setChoices([]);
                    setStep("choose");
                  }}
                >
                  Change matches
                </button>
              )}
              {saved && pending && !connected && settings && (
                <button className="btn" onClick={settings}>
                  Open Settings
                </button>
              )}
              {saved && (
                <button
                  className="btn primary"
                  onClick={
                    pending && connected ? () => setStep("saved") : leave
                  }
                >
                  {pending
                    ? connected
                      ? "Continue to verification"
                      : "Close for now"
                    : "Done"}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
export default MatchForm;
