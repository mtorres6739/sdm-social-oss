import React, { useEffect, useRef, useState } from "react";

// Share one object URL per eligible path, with three in-flight requests
// at most. Never follow a redirect or retry a failed photo automatically.
export function usePhotos(items, onRevoked) {
  const [images, update] = useState(new Map());
  const retry = useRef(null);
  useEffect(() => {
    let live = true,
      active = 0;
    const blobs = new Set(),
      queue = [...new Set(items.flatMap((item) => item.media))];
    const put = (src, value) => {
      if (live) update((m) => new Map(m).set(src, value));
    };
    async function read(src) {
      try {
        if (!/^\/media\/[a-f0-9-]{36}\.jpg$/.test(src)) throw Error();
        const res = await fetch(src, {
          cache: "no-store",
          redirect: "error",
          mode: "same-origin",
        });
        if (res.status === 401 || res.status === 403) return onRevoked();
        if (
          !res.ok ||
          !res.headers.get("content-type")?.startsWith("image/jpeg")
        )
          throw Error();
        const bytes = await res.blob();
        if (!live) return;
        const url = URL.createObjectURL(bytes);
        blobs.add(url);
        const img = new Image();
        img.src = url;
        await img.decode();
        put(src, url);
      } catch {
        put(src, false);
      } finally {
        active--;
        pump();
      }
    }
    function pump() {
      while (live && active < 3 && queue.length) {
        active++;
        read(queue.shift());
      }
    }
    retry.current = (src) => {
      put(src, null);
      queue.push(src);
      pump();
    };
    pump();
    return () => {
      live = false;
      for (const url of blobs) URL.revokeObjectURL(url);
    };
  }, [items]);
  return [images, retry];
}
export function Photo({ src, alt, images, retry, mark }) {
  const url = images.get(src);
  const [failed, setFailed] = useState(null);
  if (url === false || (url && url === failed))
    return (
      <button className="text" onClick={() => retry.current(src)}>
        Photo unavailable · Retry {alt}
      </button>
    );
  return url ? (
    <img
      src={url}
      alt={alt}
      onLoad={() => mark(true)}
      onError={() => {
        mark(false);
        setFailed(url);
      }}
    />
  ) : (
    <small>Loading photo…</small>
  );
}
