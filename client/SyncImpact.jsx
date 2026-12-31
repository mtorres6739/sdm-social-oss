import React, { useEffect, useRef, useState } from "react";
import { monthName } from "./analytics.js";
import { exceptionGroups, issueInfo } from "./report-exceptions.js";
import "./sync-impact.css";

function amount(n, noun) {
  return n + " " + noun + (n === 1 ? "" : "s");
}

function ClientList({ rows, title }) {
  const [query, search] = useState("");
  if (!rows.length) return null;
  const found = rows.filter((row) =>
    row.label.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <details className="impactList">
      <summary>
        {title} ({rows.length})
      </summary>
      {rows.length > 5 && (
        <input
          type="search"
          aria-label={"Search " + title}
          placeholder="Search clients"
          value={query}
          onChange={(event) => search(event.target.value)}
        />
      )}
      <ul aria-label={title} tabIndex={0}>
        {found.map(({ label, months, month, code }, index) => (
          <li key={index}>
            <strong>{label}</strong>
            <span>
              {months
                ? months.map(monthName).join(", ")
                : [issueInfo(code).reason, month && monthName(month)]
                    .filter(Boolean)
                    .join(" · ")}
            </span>
          </li>
        ))}
        {!found.length && <li role="status">No clients match this search.</li>}
      </ul>
    </details>
  );
}

function GroupEffects({ groups }) {
  if (!groups?.length) return null;
  const list = groups.flatMap((g, i) =>
    g.workspaces.map((w) => ({ ...w, n: i + 1 })),
  );
  const total = (key) => list.reduce((sum, w) => sum + w[key], 0);
  const invitations = groups.reduce((sum, g) => sum + g.invitations, 0);
  const unassigned = list.filter((w) => !w.profiles.length).length;
  return (
    <section className="groupEffects">
      <h3>
        {amount(groups.length, "saved group")} ·{" "}
        {amount(list.length, "workspace")}
      </h3>
      <p>
        One sync checks every saved assignment, including clients outside your
        filters. Confirmed matches can restore editing.
      </p>
      {!!total("transfers") && (
        <p>
          <strong>
            {amount(total("transfers"), "profile transfer")} proposed.
          </strong>
        </p>
      )}
      {!!total("resets") && (
        <p className="matchLost">
          <strong>
            {amount(total("resets"), "local post")} could return to Draft
            without destinations.
          </strong>
        </p>
      )}
      {!!unassigned && (
        <p>{amount(unassigned, "workspace")} would remain unassigned.</p>
      )}
      {!!invitations && (
        <p>
          {amount(invitations, "profile")} with open invitations. Affected
          groups stay pending until revoked or expired.
        </p>
      )}
      <details className="impactList">
        <summary>Review saved assignments</summary>
        <ul tabIndex={0} aria-label="Saved assignments">
          {list.map((w) => (
            <li key={w.id}>
              <strong>
                Group {w.n} · {w.name}
              </strong>
              <span>
                {w.profiles
                  .map(
                    (p) => p.label + " (" + amount(p.accounts, "account") + ")",
                  )
                  .join(", ") || "No profile assigned"}
              </span>
              {(w.transfers > 0 || w.resets > 0) && (
                <span>
                  {amount(w.transfers, "transfer")} ·{" "}
                  {amount(w.resets, "post reset")}
                </span>
              )}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

function Summary({ data, previousImport, verifyAll }) {
  const {
    sources: { zuops, zernio },
    clients,
    reports,
    months,
    approvals,
    blockers = [],
  } = data;
  const groups = Object.entries(exceptionGroups).map(([key, label]) => {
    const rows = blockers.filter((b) => issueInfo(b.code).group === key);
    return <ClientList key={key} title={label} rows={rows} />;
  });
  return (
    <>
      <p id="impactScope">
        Agency-wide · {amount(clients, "reporting client")} ·{" "}
        {[zuops && "ZUOPS", zernio && "Zernio"].filter(Boolean).join(" + ")}
      </p>
      {previousImport !== undefined && (
        <p role="status">
          {data.syncedAt === previousImport
            ? "No newer saved import was found."
            : "A newer import was saved. Check Analytics before starting another sync."}{" "}
          Last saved import or sync:{" "}
          {data.syncedAt ? new Date(data.syncedAt).toLocaleString() : "unknown"}
          .
        </p>
      )}
      <section>
        <h3 id="impactCount">
          {reports
            ? amount(reports, "approved report") +
              " across " +
              amount(months, "month")
            : "No current report approvals"}
        </h3>
        <p id="impactWarning">
          {zernio
            ? reports
              ? "A new post sync changes the source timestamp. Each approved report will need a fresh review before export, even if totals stay the same."
              : "Zernio will refresh accounts and posts. No approved reports need another review right now."
            : "Only workspaces and brands will refresh. This cannot update post history. Changed names or ownership may pause reports."}
        </p>
        <ClientList rows={approvals} title="Clients with approvals" />
      </section>
      {!verifyAll && (
        <section>
          <h3>Latest closed month · {blockers.length} not ready</h3>
          {!!blockers.length && (
            <p>
              One reason per client. A sync may update several reports but
              cannot guarantee a fix.
            </p>
          )}
          {groups}
        </section>
      )}
      <p>
        Based on saved records. Sync won’t publish posts, approve reports or
        send anything to clients.
      </p>
    </>
  );
}

export default function SyncImpact({
  request,
  Modal,
  close,
  onRevoked,
  onSynced,
  verification,
  verifyAll = false,
  children,
}) {
  const match = verification?.match;
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [version, reload] = useState(0);
  const [running, setRunning] = useState(false);
  const submitting = useRef(false);
  const previousImport = useRef(undefined);
  const cancelButton = useRef(null);
  const retryButton = useRef(null);
  const cancel = () => {
    if (!submitting.current) close();
  };
  function clear(message) {
    setPreview(null);
    setError(message);
  }
  useEffect(() => {
    if (error) retryButton.current?.focus();
  }, [error]);
  useEffect(() => {
    let active = true;
    cancelButton.current?.focus({ preventScroll: true });
    const invalidate = () => {
      if (!document.hidden || submitting.current) return;
      active = false;
      clear("This preview was paused. Check the latest impact before syncing.");
    };
    document.addEventListener("visibilitychange", invalidate);
    invalidate();
    if (active)
      request(
        "/api/agency/sync-impact" +
          (match
            ? "?match=" +
              encodeURIComponent(match.id) +
              "&revision=" +
              encodeURIComponent(match.revision)
            : verifyAll
              ? "?verifyAll=1"
              : ""),
      )
        .then((data) => {
          if (!active || document.hidden) return;
          if (verifyAll && !data.pendingGroups?.length)
            return clear("No saved matches to verify. Refresh account health.");
          if ((match || verifyAll) && !data.sources.zernio)
            return clear("Connect Zernio in Settings to verify profiles.");
          setPreview(data);
        })
        .catch((e) => {
          if (e.status === 401 || e.status === 403) return onRevoked();
          if (active) clear(e.message);
        });
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", invalidate);
    };
  }, [version, match?.id, match?.revision, verifyAll]);
  async function confirm() {
    if (submitting.current || !preview || document.hidden) return;
    submitting.current = true;
    verification?.start();
    setRunning(true);
    try {
      const { revision, expires } = preview;
      await request("/api/sync", {
        confirm: true,
        revision,
        expires,
        ...(match ? { match } : verifyAll ? { verifyAll: true } : {}),
      });
    } catch (e) {
      if (e.status === 401 || e.status === 403) return onRevoked();
      // A lost reply may mean the import committed. Re-read the match,
      // never repeat the write or assume it failed.
      if (match || verifyAll) {
        const provider =
          e.status === 502 && /^(Zernio|ZUOPS)\b/.exec(e.message)?.[1];
        return onSynced(
          e.status === 409 ? "stale" : provider || "uncertain",
          preview,
        );
      }
      submitting.current = false;
      setRunning(false);
      if (e.status !== 409) previousImport.current = preview.syncedAt;
      clear(
        e.status === 409
          ? e.message
          : "Couldn’t confirm sync completion. Refresh the preview to check the last saved import. This won’t retry the sync.",
      );
      return;
    }
    await onSynced(null, preview);
  }
  return (
    <Modal
      title={
        match
          ? "Finish verification"
          : verifyAll
            ? "Verify saved groups"
            : "Review agency sync"
      }
      close={cancel}
      locked={running}
    >
      <div className="syncImpact">
        {running ? (
          <p role="status">
            {match
              ? "Syncing accounts and checking the saved match…"
              : "Syncing agency data…"}{" "}
            Keep this window open.
          </p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : preview && match ? (
          <>
            {children}
            <div className="verifyScope">
              <p id="impactScope">
                <strong>Agency-wide sync</strong> ·{" "}
                {amount(preview.clients, "reporting client")} ·{" "}
                {preview.sources.zuops ? "ZUOPS + " : ""}Zernio
              </p>
              <p id="impactWarning">
                Refreshes accounts and posts
                {preview.sources.zuops ? ", workspaces and brands" : ""}.
                Nothing will be published or sent to clients.
              </p>
              {preview.otherPending > 0 && (
                <p className="matchLost">
                  This can also activate{" "}
                  {amount(preview.otherPending, "other saved match group")} and
                  reset affected local posts to Draft without destinations.
                </p>
              )}
              <p id="impactCount">
                {preview.reports ? (
                  <strong className="matchLost">
                    {amount(preview.reports, "approved report")} will need
                    review again before export.
                  </strong>
                ) : (
                  "No approved reports will need another review."
                )}
              </p>
              <ClientList rows={preview.approvals} title="Affected reports" />
            </div>
          </>
        ) : preview ? (
          <Summary
            data={preview}
            previousImport={previousImport.current}
            verifyAll={verifyAll}
          />
        ) : (
          <p role="status">
            Checking approvals and exceptions from saved records…
          </p>
        )}
        {!running && preview && (!match || preview.otherPending > 0) && (
          <GroupEffects groups={preview.pendingGroups} />
        )}
        <div className="end">
          <button
            className="btn"
            ref={cancelButton}
            onClick={cancel}
            disabled={running}
          >
            {match ? "Close for now" : "Cancel"}
          </button>
          {error && verification?.settings && (
            <button className="btn" onClick={verification.settings}>
              Open Settings
            </button>
          )}
          {error && (
            <button
              className="btn"
              ref={retryButton}
              onClick={() => {
                if (match) return verification.reload();
                setError("");
                reload((v) => v + 1);
              }}
            >
              {match ? "Check status" : "Refresh preview"}
            </button>
          )}
          {preview && !running && (
            <button
              className="btn primary"
              aria-describedby="impactScope impactCount impactWarning"
              onClick={confirm}
            >
              {match
                ? "Sync & verify"
                : verifyAll
                  ? "Sync & verify all"
                  : preview.sources.zernio
                    ? "Sync agency accounts and posts"
                    : "Sync agency workspaces"}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
