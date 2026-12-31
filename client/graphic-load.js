// A stalled shared font promise should time out once, not once per draft.
const delayed = new WeakSet();
export function readyFonts(ready, signal, timeout = 8000) {
  if (!ready) return Promise.resolve();
  const message = "Fonts haven’t loaded. Reopen the preview to retry.";
  if (delayed.has(ready)) return Promise.reject(Error(message));
  return new Promise((resolve, reject) => {
    let settled = false;
    const abort = () => finish(Error("Preview cancelled."));
    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve();
    }
    const timer = setTimeout(() => {
      delayed.add(ready);
      finish(Error(message));
    }, timeout);
    if (signal?.aborted) return abort();
    signal?.addEventListener("abort", abort, { once: true });
    ready.then(
      () => {
        delayed.delete(ready);
        finish();
      },
      () => finish(Error(message)),
    );
  });
}

// A preview waiting on a stalled fetch must not block the rest of the queue.
export function readGraphicImage(url, signal, timeout = 12000) {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const image = new Image();
    const abort = () => finish(Error("Preview cancelled."));
    const timer = setTimeout(
      () =>
        finish(Error("Photo timed out. Choose another or reopen the preview.")),
      timeout,
    );
    function finish(error) {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      image.onload = image.onerror = null;
      if (error) {
        image.removeAttribute("src");
        reject(error);
      } else resolve(image);
    }
    if (signal?.aborted) return abort();
    signal?.addEventListener("abort", abort, { once: true });
    image.onload = () =>
      finish(
        image.naturalWidth * image.naturalHeight > 40000000
          ? Error("Choose a photo under 40 megapixels.")
          : null,
      );
    image.onerror = () =>
      finish(
        Error(
          "Couldn’t open a photo or logo. Choose another image or update the brand kit.",
        ),
      );
    image.src = url;
  });
}
