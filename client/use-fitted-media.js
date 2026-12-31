import { useState, useEffect, useRef } from "react";
import { movie, ruleFor } from "./network-rules.js";
import { pickerMedia } from "./image-actions.js";
import { fitPhoto, readFitSource } from "./fit-images.js";

// Original URLs live in working rows. Preview blobs and files never enter
// the saved post, nor do they get uploaded simply because a tab was opened.
export function useFittedMedia(c, rows, options) {
  const cache = useRef(new Map());
  const [, render] = useState(0);
  const needed = new Map();
  const librarySet = new Set(pickerMedia(c, options?.embedded));
  const keyFor = (platform, src) =>
    JSON.stringify([
      c.id,
      platform,
      src,
      c.assetInfo?.[src]?.digest,
      librarySet.has(src),
    ]);
  for (const row of rows) {
    if (!row.adapted || !ruleFor(row.platform)?.photos) continue;
    for (const src of row.media) {
      if (movie(src)) continue;
      const key = keyFor(row.platform, src);
      needed.set(key, { src, platform: row.platform });
    }
  }
  const signature = JSON.stringify([...needed.keys()]);
  useEffect(() => {
    const map = cache.current;
    const controller = new AbortController();
    const { signal } = controller;
    for (const [key, value] of map) {
      if (!needed.has(key)) {
        if (value.url) URL.revokeObjectURL(value.url);
        map.delete(key);
      }
    }
    async function prepare() {
      for (const [key, { src, platform }] of needed) {
        if (signal.aborted) return;
        if (map.has(key)) continue;
        try {
          const result = await fitPhoto(c, src, platform, {
            ...options,
            signal,
          });
          if (signal.aborted) return;
          map.set(key, { ...result, url: URL.createObjectURL(result.file) });
        } catch (e) {
          if (e.status === 401 || e.status === 403) {
            options.denied();
            return;
          }
          if (signal.aborted) return;
          map.set(key, {
            error:
              "Couldn’t fit this photo. Replace it from the image bank or remove it.",
          });
        }
        render((n) => n + 1);
      }
    }
    prepare();
    return () => controller.abort();
  }, [signature, c.id]);
  useEffect(
    () => () => {
      for (const v of cache.current.values())
        if (v.url) URL.revokeObjectURL(v.url);
      cache.current.clear();
    },
    [c.id],
  );
  const library = [...(c.library || [])],
    assetInfo = { ...c.assetInfo };
  const files = new Map(),
    errors = [];
  const previews = rows.map((r, i) => {
    if (!r.adapted) return r;
    const media = r.media.map((src) => {
      const key = keyFor(r.platform, src);
      if (!needed.has(key)) return src;
      const found = cache.current.get(key);
      if (!found?.url) {
        errors[i] = found?.error || "Fitting photos…";
        return src;
      }
      library.push(found.url);
      assetInfo[found.url] = found.info;
      files.set(found.url, found);
      return found.url;
    });
    return { ...r, media };
  });
  async function materialize(input) {
    const out = [];
    const sources = new Map();
    try {
      for (const item of files.values()) {
        if (
          item.digest &&
          sources.has(item.src) &&
          item.digest !== sources.get(item.src)
        )
          throw Error("A source photo changed. Reopen the editor.");
        if (item.digest && !sources.has(item.src)) {
          await readFitSource(c, item.src, {
            ...options,
            signal: AbortSignal.timeout(15000),
            expected: item.digest,
          });
          sources.set(item.src, item.digest);
        }
      }
      for (const r of input.rows) {
        const media = [];
        for (const src of r.media) {
          const item = files.get(src);
          if (!item) {
            media.push(src);
            continue;
          }
          if (!item.saved) {
            if (!cache.current.size) throw Error("Reopen the editor.");
            item.saved = await options.upload(item.file);
          }
          media.push(item.saved);
        }
        out.push({ ...r, media });
      }
      return { ...input, rows: out, fitSources: [...sources] };
    } catch (e) {
      if (e.status === 401 || e.status === 403) options.denied();
      throw e;
    }
  }
  return {
    workspace: { ...c, library, assetInfo },
    previews,
    errors,
    files,
    materialize,
  };
}
