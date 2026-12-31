// One real workspace and no transfers, retirements or missing destinations.
// Offer the existing placement for review; only an explicit save can stage it.
export function simpleMatch(data) {
  if (
    data.problem ||
    data.former.length ||
    data.missing.length ||
    data.workspaces.length !== 1 ||
    !data.profiles.length
  )
    return false;
  const [w] = data.workspaces;
  const accounts = new Set(
    data.profiles.flatMap((p) => p.accounts.map((a) => a.id)),
  );
  return (
    data.profiles.every((p) => p.owner === w.id && p.previousOwner === w.id) &&
    w.accountsInUse.every((ids) => ids.every((id) => accounts.has(id))) &&
    data.pairs.every(
      (x) =>
        x.workspace === w.id && data.profiles.some((p) => p.id === x.profile),
    )
  );
}

// A successful import is not evidence that this client was verified.
export function verificationOutcome(before, after, id) {
  const target = after.workspaces.find((w) => w.id === id);
  if (
    !target ||
    after.problem ||
    after.state === "review" ||
    before.pairs.length !== after.pairs.length ||
    !before.pairs.every((p) =>
      after.pairs.some(
        (x) => x.profile === p.profile && x.workspace === p.workspace,
      ),
    )
  )
    return "changed";
  if (after.outstanding.length) return "invitation";
  if (after.state === "pending") return "pending";
  if (target.matchState === "unassigned") return "unassigned";
  if (
    after.state === "confirmed" &&
    target.matchState === "confirmed" &&
    after.pairs.some((p) => p.workspace === id) &&
    after.profiles.length === after.pairs.length &&
    after.profiles.every((p) =>
      after.pairs.some((x) => x.profile === p.id && x.workspace === p.owner),
    )
  )
    return "verified";
  return "changed";
}
