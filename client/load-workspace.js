// During deployment, cached entry code may still point to a retired JS or CSS file.
// Only the initial dynamic import can trigger a reload, never API calls or edits.
const retryKey = "sdm-workspace-retry";

// Pasting a link while already on /approvals can change only the fragment.
// Role and scope are boot-time state, so don't carry them across access links.
export function watchAccessLinks(browser = window) {
  const access = (hash) => /(?:^#|&)(?:client|connect)=/.test(hash);
  browser.addEventListener("hashchange", ({ oldURL, newURL }) => {
    const oldHash = new URL(oldURL).hash,
      nextHash = new URL(newURL).hash;
    if (oldHash !== nextHash && (access(oldHash) || access(nextHash)))
      browser.location.reload();
  });
}
const failedAsset =
  /failed to fetch dynamically imported module|importing a module script failed|loading chunk .* failed|error loading dynamically imported module|unable to preload css/i;

export function resumePractice(browser = window) {
  try {
    return (
      browser.location.pathname === "/" &&
      browser.sessionStorage.getItem(retryKey) === "practice"
    );
  } catch {
    return false;
  }
}

export async function loadWorkspace(load, practice = false, browser = window) {
  try {
    await load();
  } catch (error) {
    if (!failedAsset.test(error?.message)) throw error;
    try {
      const store = browser.sessionStorage;
      if (!store.getItem(retryKey)) {
        store.setItem(retryKey, practice ? "practice" : "workspace");
        browser.location.reload();
        return;
      }
    } catch {
      // Without per-tab storage we can't guarantee a bounded retry.
    }
    throw error;
  }
  try {
    browser.sessionStorage.removeItem(retryKey);
  } catch {}
}
