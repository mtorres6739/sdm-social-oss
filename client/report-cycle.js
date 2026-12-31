import { analyticsSnapshot } from "./analytics.js";
import { exceptionStatus } from "./report-exceptions.js";
import { reportDocument } from "./report-file.js";

const conflict = (message, status = 409) => {
  throw Object.assign(Error(message), { status });
};
export const reviewLabels = {
  pending: "Needs review",
  changed: "Changed",
  approved: "Approved",
  blocked: "Not ready",
};
export const needsReview = (r) =>
  r.review?.state === "pending" || r.review?.state === "changed";

// Only the export decision releases a clean document. The browser may
// print the matched preview once after checking that decision.
export function reviewPreview(document, approved) {
  const guard =
    '<style id="review-guard">@media print{body:not(.reportReleased)>*{display:none!important}body:not(.reportReleased):before{content:"Use the approved report print action in Analytics."}}</style>';
  const banner = approved
    ? ""
    : '<div style="background:#fff3e9;padding:10px 16px;font-weight:600;color:#8a391a">Draft · Not approved for export</div>';
  return document
    .replace("</head>", guard + "</head>")
    .replace("<body>", "<body>" + banner);
}

// Drafts are views, not generated files. Only an explicit decision creates
// a private receipt. Never store report HTML, post text or reviewer grants.
export function reviewSnapshot(db, month, id, options) {
  const { now = new Date(), digest, offline = false } = options;
  const receipts = new Map(
    (db.reportReviews || []).map((r) => [
      JSON.stringify([r.client, r.month]),
      r,
    ]),
  );
  const review = (c, snapshot, detail, code, affected) => {
    const { report: r, month: period } = snapshot;
    if (code)
      return exceptionStatus(
        c,
        snapshot,
        code,
        month,
        detail || offline || options.readOnly ? null : digest,
        affected,
      );
    if (!r.complete || r.reason) conflict("Unverified report evidence.");
    const receipt = receipts.get(JSON.stringify([c.id, period]));
    if (!detail && !receipt?.content)
      return { state: "pending", month: period };
    // Bind even when a sync in the same minute renders an identical label,
    // ownership changes without affecting totals, or a template is revised.
    const content = digest(
      JSON.stringify([
        c.id,
        period,
        [...c.profiles].sort(),
        c.matchState ?? null,
        snapshot.postsSyncedAt,
        reportDocument(snapshot, offline),
      ]),
    );
    const approved = receipt?.content === content;
    const state = approved
      ? "approved"
      : receipt?.content
        ? "changed"
        : "pending";
    return {
      state,
      month: period,
      ...(detail
        ? {
            revision: digest(JSON.stringify([content, receipt?.version || 0])),
            ...(approved ? { approvedAt: receipt.at } : {}),
            ...(options.internal
              ? { content, version: receipt?.version || 0 }
              : {}),
          }
        : {}),
    };
  };
  const result = analyticsSnapshot(
    db,
    month,
    id,
    now,
    review,
    options.includeIds,
  );
  if (result.report)
    result.preview = reviewPreview(
      reportDocument(result, offline),
      result.review.state === "approved",
    );
  return result;
}

// Re-derive one exception against the same roster as the destination.
// No receipts are needed: it must still be blocked, not merely unapproved.
export function currentException(db, period, id, check, options) {
  if (typeof check !== "string" || !check || !id)
    conflict("Choose an exception.", 400);
  const { rows } = reviewSnapshot(
    { ...db, reportReviews: [] },
    period,
    undefined,
    options,
  );
  const row = rows.find((r) => r.id === id);
  const review = row?.review;
  if (!review?.action || review.check !== check)
    conflict("The report changed. Check the updated exceptions.");
  return { id, check, action: review.action, month: review.month };
}

// Require one exact previously viewed revision even for printing. No
// delivery or filesystem work happens here. The caller commits or discards.
export function reportDecision(db, month, id, input, options) {
  if (
    typeof id !== "string" ||
    !id ||
    !input ||
    !["approve", "reopen", "export"].includes(input.action) ||
    typeof input.revision !== "string" ||
    !input.revision
  )
    conflict("Choose a report and a valid review action.", 400);
  const now = options.now || new Date();
  const snapshot = reviewSnapshot(db, month, id, {
    ...options,
    now,
    internal: true,
  });
  const { state, content, version, revision } = snapshot.review;
  if (state === "blocked" || revision !== input.revision)
    conflict("The report changed. Review the current draft before continuing.");
  const approved = state === "approved";
  if (input.action === "export") {
    if (!approved) conflict("Approve this report before exporting.");
    return {
      document: reportDocument(snapshot, options.offline),
      id,
      month,
      revision,
    };
  }
  if ((input.action === "approve") === approved)
    conflict("Review status changed. Refresh the preview.");
  const receipt = {
    client: id,
    month,
    content: approved ? null : content,
    version: version + 1,
    at: now.toISOString(),
  };
  const reportReviews = [
    ...(db.reportReviews || []).filter(
      (r) => r.client !== id || r.month !== month,
    ),
    receipt,
  ];
  const next = { ...db, reportReviews };
  return {
    next,
    snapshot: reviewSnapshot(next, month, id, { ...options, now }),
  };
}
