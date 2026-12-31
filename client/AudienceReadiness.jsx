import React, { useState, useLayoutEffect, useRef } from "react";
import { ArrowLeft, RefreshCw, Search } from "lucide-react";
import { syncLabel } from "./report-file.js";
import "./audience-readiness.css";

const networks = {
  instagram: "Instagram",
  facebook: "Facebook",
  linkedin: "LinkedIn",
  other: "Other networks",
};
const reasons = {
  identity: [
    "Check workspace identity",
    "Ask an administrator to verify the workspace name and unique ID.",
  ],
  workspace: [
    "Check the source workspace",
    "Confirm that the posting profile still belongs to an active agency workspace.",
  ],
  hold: [
    "Ownership on hold",
    "Check profile matching and pending verification in Clients. Account details stay hidden.",
  ],
  invitation: [
    "Connection pending",
    "A saved invitation may still be open. Verify it before considering this client.",
  ],
  profile: [
    "One profile required",
    "This initial screen needs exactly one posting profile. Don’t reassign profiles just to qualify.",
  ],
  implicit: [
    "Match not confirmed",
    "A name match is not proof. Ask an administrator to verify ownership at the source.",
  ],
  accounts: [
    "No saved accounts",
    "Verify the posting profile and its connected accounts at the source.",
  ],
  mapping: [
    "Check account ownership",
    "The saved account history is incomplete or conflicts with the current owner.",
  ],
  unsupported: [
    "Outside pilot scope",
    "Only Instagram, Facebook and LinkedIn are considered.",
  ],
  connection: [
    "Connection not verified",
    "The saved connection is not marked connected.",
  ],
  zone: [
    "Missing time zone",
    "Verify the workspace time zone to check the post import.",
  ],
  unknown: [
    "Unknown import time",
    "The posting history needs a valid import or sync time.",
  ],
  stale: [
    "Older post history",
    "The last post import predates the close of this client’s previous local month.",
  ],
  empty: [
    "No qualifying posts",
    "Check for imported Published posts with unique IDs and supported, connected destinations.",
  ],
};

const types = [
  ["candidate", "Local candidates"],
  ["excluded", "Other accounts"],
  ["review", "Client checks"],
];

export default function AudienceReadiness({ request, onRevoked, back }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [query, search] = useState("");
  const [network, filter] = useState("");
  const [category, choose] = useState(null);
  const [limit, expand] = useState(25);
  const heading = useRef(null),
    first = useRef(null),
    next = useRef(null);
  const refresh = useRef(null);
  const resumeFocus = useRef(false);
  const table = useRef(null);
  const categories = useRef(null);
  useLayoutEffect(() => {
    heading.current.focus();
    let generation = 0,
      waiting = false;
    const load = async () => {
      if (document.hidden) {
        generation++;
        waiting = false;
        if (
          table.current?.contains(document.activeElement) ||
          categories.current?.contains(document.activeElement)
        )
          resumeFocus.current = true;
        setData(null);
        setBusy(true);
        return;
      }
      if (waiting) return;
      const current = ++generation;
      waiting = true;
      setBusy(true);
      setError("");
      try {
        const value = await request("/api/agency/audience-readiness");
        if (current === generation && !document.hidden) {
          setData(value);
          choose(
            (old) =>
              old ??
              (value.clients.some((c) =>
                c.accounts.some((a) => a.reason === "candidate"),
              )
                ? "candidate"
                : value.clients.some((c) => c.accounts.length)
                  ? "excluded"
                  : "review"),
          );
        }
      } catch (e) {
        if (e.status === 401 || e.status === 403) return onRevoked();
        if (current === generation) {
          setData(null);
          setError("Couldn’t check saved records. Refresh to try again.");
        }
      } finally {
        if (current === generation) {
          waiting = false;
          setBusy(false);
        }
      }
    };
    refresh.current = load;
    load();
    const timer = setInterval(load, 60000);
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", load);
    return () => {
      generation++;
      clearInterval(timer);
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);
  useLayoutEffect(() => {
    if (!resumeFocus.current || busy || document.hidden) return;
    resumeFocus.current = false;
    if (document.activeElement === document.body)
      (table.current?.querySelector("h2") || heading.current)?.focus();
  }, [data, busy]);
  useLayoutEffect(() => {
    if (next.current !== null) (first.current || heading.current)?.focus();
    next.current = null;
  }, [limit]);
  const accounts = [],
    review = [];
  for (const client of data?.clients || []) {
    if (client.reason)
      review.push({ client: client.name, reason: client.reason });
    else
      for (const a of client.accounts)
        accounts.push({ ...a, client: client.name });
  }
  const hint = query.trim().toLowerCase();
  const byName = (a, b) =>
    a.client.localeCompare(b.client) ||
    (a.name || "").localeCompare(b.name || "");
  const rows = {
    candidate: accounts
      .filter((r) => r.reason === "candidate")
      .sort((a, b) => b.posts - a.posts || byName(a, b)),
    excluded: accounts.filter((r) => r.reason !== "candidate").sort(byName),
    review: review.sort(byName),
  };
  const checking = category === "review";
  const matches = (rows[category] || []).filter(
    (r) =>
      (!network || r.network === network) &&
      [r.client, r.name, networks[r.network], reasons[r.reason]?.[0]].some(
        (text) => text?.toLowerCase().includes(hint),
      ),
  );
  const clients = new Set(rows.candidate.map((a) => a.client)).size;
  return (
    <div className="analytics audience">
      <div className="reportBar">
        <h2 ref={heading} tabIndex={-1}>
          Audience readiness
        </h2>
        <button className="btn" onClick={back}>
          <ArrowLeft />
          Monthly reports
        </button>
      </div>
      <section className="reportCycle">
        <div>
          <h3>
            {data
              ? rows.candidate.length +
                " candidate account" +
                (rows.candidate.length === 1 ? "" : "s") +
                " across " +
                clients +
                " client" +
                (clients === 1 ? "" : "s")
              : "Check local account evidence"}
          </h3>
          <p>
            Saved records only. Live metrics are off. Provider access, plan
            eligibility and costs are unverified.
          </p>
          <details>
            <summary>What qualifies?</summary>
            <p>
              One explicitly confirmed posting profile, a supported connected
              account, no open invitations on file and a post import since the
              client’s last month closed. We check all saved months, not the
              report filter.
            </p>
            <p>
              Only distinct imported posts marked Published count. Every
              destination must match and use Instagram, Facebook or LinkedIn. A
              post that also targets X is excluded everywhere.
            </p>
            <p>
              Counts are per account, not unique agency posts, delivery
              confirmations or engagement. Before a live test, verify
              publication IDs, permissions, cost controls and retention rules
              separately.
            </p>
          </details>
        </div>
      </section>
      <div className="reportSync">
        <span>
          All saved months
          {data
            ? " · Post import or sync: " + syncLabel(data.postsSyncedAt)
            : ""}
        </span>
        <button
          className="btn"
          aria-disabled={busy}
          onClick={() => {
            if (!busy) refresh.current();
          }}
        >
          <RefreshCw />
          Refresh saved data
        </button>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Checking saved accounts…</p>
      ) : (
        <>
          <div
            className="reportFilters"
            ref={categories}
            role="group"
            aria-label="Readiness list"
          >
            {types.map(([key, title]) => (
              <button
                key={key}
                aria-pressed={key === category}
                onClick={() => {
                  if (key === category) return;
                  choose(key);
                  expand(25);
                  filter("");
                  search("");
                }}
              >
                {title}
                <b>{rows[key].length}</b>
              </button>
            ))}
          </div>
          <div ref={table} className="reportTable" aria-busy={busy}>
            <div className="reportQuery">
              <h2 tabIndex={-1} aria-live="polite">
                {matches.length} {checking ? "client" : "account"}
                {matches.length === 1 ? "" : "s"}
              </h2>
              <label>
                <Search size={16} />
                <input
                  type="search"
                  value={query}
                  aria-label="Search readiness"
                  placeholder={
                    checking ? "Client or reason" : "Client or account"
                  }
                  onChange={(e) => {
                    search(e.target.value);
                    expand(25);
                  }}
                />
              </label>
              {!checking && (
                <select
                  aria-label="Filter network"
                  value={network}
                  onChange={(e) => {
                    filter(e.target.value);
                    expand(25);
                  }}
                >
                  <option value="">All networks</option>
                  {Object.entries(networks)
                    .filter(
                      ([key]) =>
                        key === network ||
                        rows[category].some((r) => r.network === key),
                    )
                    .map(([key, name]) => (
                      <option key={key} value={key}>
                        {name}
                      </option>
                    ))}
                </select>
              )}
            </div>
            <p className="reportHint">
              {checking
                ? "These clients need a check before we can show account details."
                : category === "candidate"
                  ? "Most qualifying posts first. A cross-post counts once per eligible account."
                  : "These accounts are not local candidates. Missing evidence is not a zero."}
            </p>
            {matches.slice(0, limit).map((r, i) => (
              <div
                className="audienceRow"
                ref={i === next.current ? first : null}
                key={JSON.stringify([r.client, r.name])}
                tabIndex={-1}
              >
                <div>
                  <strong>{r.client}</strong>
                  {r.name && (
                    <small>
                      {networks[r.network]} · {r.name}
                    </small>
                  )}
                </div>
                {r.reason === "candidate" ? (
                  <div className="audienceCount">
                    <b>{r.posts}</b> qualifying{" "}
                    {r.posts === 1 ? "post" : "posts"}
                  </div>
                ) : (
                  <div>
                    <strong>{reasons[r.reason][0]}</strong>
                    <p>{reasons[r.reason][1]}</p>
                  </div>
                )}
              </div>
            ))}
            {!matches.length && (
              <div className="reportEmpty">
                {query || network ? (
                  <>
                    <span>No matches.</span>
                    <button
                      className="btn"
                      onClick={() => {
                        search("");
                        filter("");
                        expand(25);
                        heading.current.focus();
                      }}
                    >
                      Clear filters
                    </button>
                  </>
                ) : checking ? (
                  "No clients need an ownership or workspace check."
                ) : category === "candidate" ? (
                  "No local candidates. Check Other accounts and Client checks."
                ) : (
                  "No other accounts to review."
                )}
              </div>
            )}
            {matches.length > limit && (
              <div className="reportEmpty">
                <button
                  className="btn"
                  onClick={() => {
                    next.current = limit;
                    expand(limit + 25);
                  }}
                >
                  Show {Math.min(matches.length - limit, 25)} more
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
