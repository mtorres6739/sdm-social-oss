import Papa from "papaparse";
import { captionLengthIssue, captionMax } from "./post-tools.js";

export function parsePostSheet(csv) {
  const { data, errors } = Papa.parse(csv, {
    header: true,
    delimiter: ",",
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim().toLowerCase(),
  });
  if (errors.length)
    throw Error(
      "Check the CSV columns and put quotes around captions containing commas.",
    );
  if (!data.length || data.length > 100)
    throw Error("Use a CSV with 1 to 100 posts.");
  return data.map((x, i) => {
    const caption = x.caption?.trim();
    const url = x.image_url?.trim() || "";
    const file = x.image_file?.trim() || "";
    const date = x.date?.trim(),
      time = x.time?.trim();
    const fail = (message) => {
      throw Error("Row " + (i + 2) + " · " + message);
    };
    if (!caption) fail("Include a caption.");
    if (caption.length > captionMax) fail(captionLengthIssue);
    if (url && file) fail("Choose either a photo link or a filename.");
    if (url) {
      let parsed;
      try {
        parsed = new URL(url);
      } catch {}
      if (parsed?.protocol !== "https:" || parsed.username || parsed.password)
        fail("Use an HTTPS photo link.");
    }
    if (file && !/^[^/\\]+\.(png|jpe?g|webp)$/i.test(file))
      fail("Use a JPG, PNG or WebP filename.");
    if (time && !date) fail("Add a date for this time.");
    const when = date ? date + "T" + (time || "09:00") : "";
    if (
      when &&
      (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(when) ||
        !Number.isFinite(Date.parse(when + "Z")) ||
        new Date(when + "Z").toISOString().slice(0, 16) !== when)
    )
      fail("Use YYYY-MM-DD and a 24-hour time like 09:30.");
    return { caption, file, when, media: url ? [url] : [] };
  });
}
