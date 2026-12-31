import { monthName } from "./analytics.js";
import { typefaces, validColor, defaultKit } from "./creative.js";

function html(value) {
  return String(value).replace(
    /[&<>"']/g,
    (s) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        s
      ],
  );
}
export function syncLabel(value) {
  const time = new Date(value);
  if (!value || !Number.isFinite(time.valueOf())) return "Not recorded";
  return (
    time.toLocaleString("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    }) + " UTC"
  );
}
export function reportAdvice(r) {
  if (!r.zone)
    return "Confirm the client time zone before interpreting scheduled dates.";
  if (r.issues)
    return "Check the affected destinations for failed or partially published posts before considering a retry. A partial post may already be live on some channels.";
  if (!r.complete)
    return r.reason === "Month not closed"
      ? "Revisit these totals after the month closes. The current counts are provisional."
      : "Confirm the posting profile and refresh post history for this period before drawing conclusions. Missing records do not mean no posts were published.";
  if (!r.total)
    return "Check account connections and the imported date range before concluding that there was no activity.";
  if (r.counts.Scheduled || r.counts.Publishing)
    return "Confirm the outcome of posts still marked Scheduled or Publishing before planning replacements.";
  if (!r.published)
    return "Check the latest post statuses and review the publishing plan. No dated post here is marked Published.";
  if (r.delta < 0)
    return "Review the posting calendar and planned breaks against last month before changing the posting frequency.";
  if (r.days < r.published / 2)
    return "Several posts share the same dates. Check whether spreading the next set across more days would suit the campaign.";
  return "Use the distribution of posting days as a starting point for the next calendar. Check audience results in each network before changing the channel mix.";
}

// Only aggregate display fields enter this standalone document. No app bundle,
// credentials, workspace snapshot, links, remote fonts or network dependencies.
export function reportDocument(
  { month, prior, postsSyncedAt, report: r },
  offline = false,
) {
  const { brand } = r;
  const primary = validColor(brand.primary)
    ? brand.primary
    : defaultKit.primary;
  const accent = validColor(brand.accent) ? brand.accent : defaultKit.accent;
  const font = Object.hasOwn(typefaces, brand.font)
    ? typefaces[brand.font]
    : typefaces.sans;
  const heading = html(monthName(month));
  const last = html(monthName(prior));
  const name = html(r.label);
  const peak = Math.max(1, ...r.daily);
  const status = Object.entries(r.counts).filter(([, n]) => n > 0);
  const list = (items, empty) =>
    items.length
      ? "<dl>" +
        items
          .map(
            ([label, count]) =>
              "<div><dt>" +
              html(label) +
              "</dt><dd>" +
              html(count) +
              "</dd></div>",
          )
          .join("") +
        "</dl>"
      : "<p>" + empty + "</p>";
  const bars = r.daily
    .map(
      (n, i) =>
        `<div class="day"><b>${n ? html(n) : ""}</b><i style="height:${Math.round((64 * n) / peak)}px"></i><span>${i + 1}</span></div>`,
    )
    .join("");
  const comparison = r.complete
    ? (r.delta > 0 ? "+" : "") +
      r.delta +
      " vs. " +
      last +
      " (" +
      r.previous +
      ")"
    : html(r.reason) + " · No comparison";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
 <title>${name} · ${heading} · Publishing report</title>
 <style>
 *{box-sizing:border-box}body{margin:0;color:#20242b;background:#fff;font:14px/1.46 Arial,sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
 main{max-width:890px;padding:clamp(18px,5vw,48px);margin:auto;border-top:9px solid ${primary}}
 header,dl div,.metrics,.pair,.folio{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap}
 .folio{font-size:13px;font-weight:600;color:#535866}h1{font:600 clamp(31px,5vw,46px)/1.08 ${font};letter-spacing:-.035em;margin:15px 0 9px}
 h2{font-size:16px;letter-spacing:-.02em;margin:0 0 6px}p,dl,dd{margin:0}p,footer{color:#535866}
 section,.metrics,.pair,footer{border-top:1px solid #d9dde2;margin-top:20px;padding-top:17px;break-inside:avoid}
 .metrics>div{flex:1;min-width:98px}.metrics strong{display:block;font:600 32px/1.2 ${font}}small{display:block;color:#515765;font-size:12px}
 .pair>div{flex:1;min-width:210px}dl div{padding:4px 0;border-bottom:1px solid #ebedf1}dd{font-weight:600}
 .bars{display:flex;gap:clamp(1px,.5vw,6px);margin:12px 0 6px}
 .day{flex:1;min-width:0;height:100px;display:flex;flex-direction:column;justify-content:end;align-items:center;font-size:11px}
 .day i{width:100%;background:${primary};border-radius:3px 3px 0 0;outline:1px solid #26314066;outline-offset:-1px}
 .day span{padding-top:4px;color:#595e69;width:100%;text-align:center;border-top:1px solid #b9bec6}
 .advice{border-left:5px solid ${accent};border-top:0;padding:2px 14px}footer{font-size:12px}footer p+p{margin-top:6px}
 @media screen and (max-width:520px){.day{font-size:9px}.day:nth-child(even) span{color:transparent}.day span{white-space:nowrap}.metrics{gap:16px}.bars{gap:1px}}
 @page{margin:13mm}
 @media print{*{print-color-adjust:exact;-webkit-print-color-adjust:exact}main{padding:14px 0 0}body{font-size:12px}h1{font-size:34px}section,.metrics,.pair,footer{margin-top:13px;padding-top:12px}.advice{padding-top:0}dl div{padding:2px 0}}
 </style></head><body><main>
 <div class="folio"><span>${offline ? "Offline snapshot · " : ""}Monthly publishing report</span><span>${heading}</span></div>
 <h1>${name}</h1>
 <p>Post status by scheduled date · ${html(r.zone || "Time zone unconfirmed")}</p>
 <div class="metrics">
 <div><strong>${!r.complete && !r.published ? "N/A" : html(r.published)}</strong>Marked Published<small>${comparison}</small></div>
 <div><strong>${!r.complete && !r.published ? "N/A" : html(r.days)}</strong>Days with published posts</div>
 <div><strong>${html(r.total)}</strong>Dated posts, all statuses</div>
 </div>
 <section><h2>Published posts by scheduled day</h2>
 ${
   r.published
     ? `<div class="bars" role="img" aria-label="${html(
         r.daily
           .map((n, i) => (n ? "Day " + (i + 1) + ": " + n : null))
           .filter(Boolean)
           .join(", "),
       )}">${bars}</div>`
     : "<p>No dated posts marked Published in the saved records for this month.</p>"
 }
 </section>
 <div class="pair">
 <div><h2>Post status</h2>${list(status, "No dated posts this month.")}</div>
 <div><h2>Channels selected</h2>${list(r.networks, "No published posts to break down.")}
 <small>Published posts count once overall and once per selected network. This does not confirm delivery to individual accounts.</small></div></div>
 <section class="advice"><h2>Next step</h2><p>${html(reportAdvice(r))}</p></section>
 <footer><p>Post import or sync: ${html(syncLabel(postsSyncedAt))}. History may be incomplete. Agency-only and unmatched account records are excluded.</p>
 <p>Based on saved statuses, not actual publication times. Excludes posts without a usable date (${html(r.undated)} across all periods). Reach, engagement and clicks are not available.</p></footer>
 </main></body></html>`;
}
