export const timingFilters = {
  approved: "Approved",
  eligible: "Can plan",
  needsTime: "Needs time",
  gap: "14-day gap",
  conflicts: "Conflicts",
  repeats: "Repeated copy",
  flagged: "Fix first",
  saved: "Saved plans",
  check: "Check calendar",
  paused: "Paused",
  all: "All",
};
export function timingRows(rows, query, filter) {
  const q = query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      r.name.toLowerCase().includes(q) &&
      (filter === "all" ||
        (filter === "gap"
          ? r.upcoming === 0
          : filter === "check"
            ? r.uncertain
            : filter === "saved"
              ? ["current", "partial", "stale"].includes(r.state)
              : !!r[filter])),
  );
}
export function suggestions(detail, keys, overrides = {}) {
  const selected = keys
    .map((key) => detail.items.find((i) => i.key === key))
    .filter((i) => i?.eligible);
  const manual = new Set(
    selected.map((i) => overrides[i.key]?.slice(0, 10)).filter(Boolean),
  );
  const days = detail.days.filter((d) => d.suggest && !manual.has(d.day));
  // Start at the first open weekday. Spread the remainder across
  // opportunities in the window; never displace active planned work.
  const missing = selected.filter(
    (i) => !Object.hasOwn(overrides, i.key) && (i.needsTime || i.clash),
  );
  const count = Math.min(missing.length, days.length);
  const defaults = new Map();
  for (let i = 0; i < count; i++) {
    const j =
      count === 1 ? 0 : Math.round((i * (days.length - 1)) / (count - 1));
    defaults.set(missing[i].key, days[j].day + "T09:00");
  }
  return selected.map((i) => ({
    key: i.key,
    when:
      overrides[i.key] ??
      (i.needsTime || i.clash ? defaults.get(i.key) || "" : i.when),
  }));
}
export function timingMatch(detail, slots, result) {
  return (
    result?.ref === detail.row.ref &&
    result.context === detail.row.context &&
    result.summary?.zone === detail.row.zone &&
    result.summary.name === detail.row.name &&
    result.summary.items.length === slots.length &&
    result.slots.length === slots.length &&
    slots.every(
      ({ key, when }, i) =>
        result.slots[i]?.key === key &&
        result.slots[i].when === when &&
        result.summary.items[i]?.key === key &&
        result.summary.items[i].proposed === when,
    )
  );
}
// A status read may race a commit. This only permits restoring inputs
// after the operator asks; it never authorizes a write or proves failure.
export function canRestoreTimes(record, receipt, draft, row, remaining) {
  return (
    !!draft &&
    !record.confirmed &&
    receipt?.saved === false &&
    receipt.operation === record.operation &&
    record.ref === row.ref &&
    draft.ref === row.ref &&
    draft.context === row.context &&
    remaining > 0
  );
}

export function timingPost(entry, selection, client) {
  const p = client.posts.find((p) => p.id === selection.id);
  if (
    !p ||
    p.status !== "Approved" ||
    p.remote ||
    p.agencyOnly ||
    entry.key !== selection.key ||
    entry.proposed !== selection.when ||
    (p.when || "") !== entry.when ||
    p.caption !== entry.caption ||
    JSON.stringify(p.media) !== JSON.stringify(entry.media)
  )
    throw Error("Check approved post");
  return { ...p, when: entry.proposed };
}
