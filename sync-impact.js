import { validMonth } from "./client/analytics.js";
import { reviewSnapshot } from "./client/report-cycle.js";

// No provider access here. The alarm is about approvals which still match
// the report today, not about every historical receipt that exists.
export function syncImpact(db, sources, options) {
  const {
    now = new Date(),
    seal,
    expires = now.getTime() + 600000,
    digest,
  } = options;
  const time = now.getTime();
  if (
    !Number.isSafeInteger(expires) ||
    expires <= time ||
    expires > time + 600000
  )
    throw Object.assign(Error("Preview expired. Review the current impact."), {
      status: 409,
    });
  const { rows } = reviewSnapshot(db, "latest", undefined, { now, digest });
  // A literal name can match another client's generated workspace label.
  // Disambiguate only this preview; never rewrite approved documents.
  if (options.displayNames)
    for (const row of rows)
      row.label = options.displayNames.get(row.id) || "Unnamed workspace";
  const names = new Set(rows.map((r) => r.label));
  const seen = new Set();
  for (const row of rows) {
    const base = row.label;
    if (seen.has(base)) {
      let n = 2;
      while (names.has(base + " · Listing " + n)) n++;
      row.label = base + " · Listing " + n;
      names.add(row.label);
    }
    seen.add(row.label);
  }
  const blockers = [];
  const current = new Map();
  const approved = new Map();
  const periods = new Set();
  function collect(row) {
    if (row.review.state !== "approved") return;
    const months = approved.get(row.id) || [];
    months.push(row.review.month);
    periods.add(row.review.month);
    approved.set(row.id, months);
  }
  for (const row of rows) {
    current.set(row.id, row);
    collect(row);
    if (row.review.state === "blocked")
      blockers.push({
        label: row.label,
        month: row.review.month,
        code: row.review.code,
      });
  }
  // Group historical candidates by month. Keep the entire identity graph
  // for name collisions and ownership, but skip other clients' post scans.
  const history = new Map();
  for (const receipt of db.reportReviews || []) {
    const { client, month } = receipt;
    const row = current.get(client);
    if (!row || row.blocked || !validMonth(month) || row.review.month === month)
      continue;
    if (!history.has(month)) history.set(month, new Map());
    history.get(month).set(client, receipt);
  }
  for (const [month, bucket] of history) {
    const receipts = [...bucket.values()].filter((r) => r.content);
    if (!receipts.length) continue;
    const includeIds = new Set(receipts.map((r) => r.client));
    const result = reviewSnapshot(
      { ...db, reportReviews: receipts },
      month,
      undefined,
      { now, digest, includeIds },
    );
    result.rows.forEach(collect);
  }
  const byLabel = (a, b) => a.label.localeCompare(b.label);
  const approvals = [...approved]
    .map(([id, months]) => ({
      label: current.get(id).label,
      months: months.sort().reverse(),
    }))
    .sort(byLabel);
  const impact = {
    sources: { zuops: !!sources.zuops, zernio: !!sources.zernio },
    clients: rows.length,
    reports: approvals.reduce((sum, r) => sum + r.months.length, 0),
    months: periods.size,
    approvals,
    blockers: blockers.sort(byLabel),
    syncedAt:
      typeof db.syncedAt === "string" &&
      Number.isFinite(Date.parse(db.syncedAt))
        ? new Date(db.syncedAt).toISOString()
        : null,
    expires,
  };
  // Include internal identities to catch equal-count substitutions and
  // reopen/reapprove cycles. Only the opaque check leaves this boundary.
  const revision = seal(
    JSON.stringify([
      impact,
      db.syncedAt,
      db.postsSyncedAt,
      db.syncId,
      db.profileHistory,
      db.matchSets?.map((s) => [
        s.state,
        s.members,
        s.roster,
        s.outstanding,
        s.confirmedAt,
        s.pairs.map((p) => [p.profile, p.workspace]),
      ]),
      db.clients
        .filter((c) => !c.demo && !c.agencyOnly)
        .map((c) => [
          c.id,
          c.name,
          c.workspace,
          c.zone,
          c.matchState,
          c.matchMissing,
          !!c.reportingHold,
          [...(c.profiles || [])].sort(),
        ]),
      rows.map(({ id, review }) => [
        id,
        review.month,
        review.state,
        review.code,
        review.check,
      ]),
      db.reportReviews?.map((r) => [r.client, r.month, r.content, r.version]),
      [...approved],
    ]),
  );
  return { ...impact, revision };
}
