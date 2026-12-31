import React from "react";

export function MatchSummary({ data, id, networkName }) {
  const accounts = data.profiles.flatMap((p) => p.accounts);
  const name = data.workspaces.find((w) => w.id === id)?.name;
  const targets = new Map(data.pairs.map((x) => [x.profile, x.workspace]));
  const transfers = data.profiles.filter(
    (p) => targets.get(p.id) !== (p.previousOwner || p.owner),
  );
  const lost = data.workspaces.reduce((total, w) => {
    const accounts = new Set(
      data.profiles
        .filter((p) => targets.get(p.id) === w.id)
        .flatMap((p) => p.accounts.map((a) => a.id)),
    );
    return (
      total +
      w.accountsInUse.filter((ids) => ids.some((a) => !accounts.has(a))).length
    );
  }, 0);
  return (
    <div className="matchPanel">
      <h3>{name} · Match saved</h3>
      <p>
        Sync to verify the saved profiles. You don’t need to assign them again.
      </p>
      <div className="verifyList">
        {data.workspaces.length === 1 &&
        !transfers.length &&
        accounts.length ? (
          <div>
            <strong>
              {data.profiles.length}{" "}
              {data.profiles.length === 1 ? "profile" : "profiles"} ·{" "}
              {accounts.length}{" "}
              {accounts.length === 1 ? "linked account" : "linked accounts"}
            </strong>
            <small>
              {[...new Set(accounts.map((a) => networkName(a.platform)))].join(
                " · ",
              )}
            </small>
          </div>
        ) : (
          data.profiles.map((p) => {
            const to = data.workspaces.find((w) => w.id === targets.get(p.id));
            return (
              <div key={p.id}>
                <strong>
                  {p.name || "Posting profile"}
                  {data.workspaces.length > 1
                    ? " → " + (to?.name || "Unassigned")
                    : ""}
                </strong>
                <small>
                  {p.accounts.map((a) => networkName(a.platform)).join(" · ") ||
                    "No linked accounts"}
                </small>
              </div>
            );
          })
        )}
      </div>
      {transfers.length > 0 && (
        <div className="matchCaution">
          {transfers.length}{" "}
          {transfers.length === 1
            ? "profile assignment"
            : "profile assignments"}{" "}
          will change. Review details before syncing.
        </div>
      )}
      {lost > 0 && (
        <div className="matchCaution">
          {lost} local {lost === 1 ? "post" : "posts"} will return to Draft
          without destinations.
        </div>
      )}
      {!data.pairs.some((x) => x.workspace === id) && (
        <div className="matchCaution">
          This client has no assigned profile and will stay paused.
        </div>
      )}
      {!!data.outstanding.length && (
        <div className="matchCaution">
          An invitation was still open on the last check. Revoke it in Zernio or
          wait for it to expire before syncing.
        </div>
      )}
    </div>
  );
}

export function MatchResult({ result, close, reload, open, Modal, settings }) {
  const [opening, setOpening] = React.useState(false);
  const provider = ["Zernio", "ZUOPS"].includes(result.reason)
    ? result.reason
    : "";
  const { state, name, reason } = result;
  const [title, message] = {
    saved: [
      "Match saved",
      "The assignment was saved. Verification still needs a sync.",
    ],
    verified: [
      "Profiles verified",
      "The saved accounts match. You can return to the calendar. No posts were published.",
    ],
    invitation: [
      "Still waiting on an invitation",
      "A Zernio connection invitation is still open. Revoke it in Zernio or let it expire, then verify again. Your choices are saved.",
    ],
    unassigned: [
      "No profile assigned",
      "This workspace has no assigned posting profile. Its calendar remains read-only.",
    ],
    pending: [
      "Verification still pending",
      "The saved profiles haven’t been confirmed yet. Check the saved match before starting another sync.",
    ],
    changed: [
      "Check the updated match",
      "The profile details or assignments changed. Review the latest records before continuing.",
    ],
    unknown: [
      "Couldn’t check verification",
      "Check the saved status before starting another sync.",
    ],
  }[state];
  if (result.refreshFailed)
    return (
      <Modal title={title} close={() => location.reload()}>
        <div className="matchPanel">
          <h3>{name}</h3>
          <p role="status">{message}</p>
          <p role="alert">
            The workspace couldn’t refresh. Reloading won’t repeat the sync.
          </p>
          <button className="btn primary" onClick={() => location.reload()}>
            Reload workspace
          </button>
        </div>
      </Modal>
    );
  return (
    <Modal title={title} close={close}>
      <div className="matchPanel">
        <h3>{name}</h3>
        {reason && (
          <div className="matchCaution">
            {provider
              ? provider +
                " could not refresh. Check its connection in Settings."
              : reason === "stale"
                ? "The sync preview changed or expired. No sync was started."
                : state === "verified"
                  ? "The sync reply was lost, but the saved match is verified."
                  : "Sync completion was uncertain. No automatic retry was made."}
          </div>
        )}
        <p role="status">{message}</p>
        <div className="matchControls">
          <button className="btn" onClick={close}>
            Close
          </button>
          {provider && settings && (
            <button className="btn" onClick={settings}>
              Open Settings
            </button>
          )}
          {state === "verified" ? (
            <button
              className="btn primary"
              disabled={opening}
              onClick={async () => {
                setOpening(true);
                await open();
                setOpening(false);
              }}
            >
              Open calendar
            </button>
          ) : (
            <button className="btn primary" onClick={reload}>
              {state === "unknown" ? "Check status" : "Review saved match"}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
