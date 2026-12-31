import "./entry.css";
import {
  loadWorkspace,
  resumePractice,
  watchAccessLinks,
} from "./load-workspace.js";
watchAccessLinks();
const find = (selector) => document.querySelector("#entry " + selector);
const message = find("p"),
  form = find("form"),
  retry = find("#retry");
const app = (practice = false) =>
  loadWorkspace(() => import("./app.jsx"), practice);

async function start() {
  if (/(?:^#|&)(?:client|connect)=/.test(location.hash)) return app();
  const response = await fetch("/api/clients");
  if (!response.ok) throw Error();
  const meta = await response.json();
  if (meta.branding?.name) find("h1").textContent = meta.branding.name;
  if (meta.agency) {
    const home = meta.branding?.homeClient;
    const agency = home && meta.clients.find((c) => c.name === home && !c.demo);
    try {
      const last = localStorage.getItem("sdm-client");
      if (agency && !meta.clients.some((c) => c.id === last && !c.demo))
        localStorage.setItem("sdm-client", agency.id);
    } catch {}
    if (location.pathname === "/")
      history.replaceState(null, "", "/dashboard" + location.search);
    return app();
  }
  const demo = find("#practice");
  demo.hidden = false;
  demo.onclick = () => {
    history.replaceState(null, "", "/");
    app(true).catch(failed);
  };
  if (resumePractice()) return app(true);
  if (!meta.login) {
    message.textContent = meta.hosted
      ? "Set AGENCY_PASSWORD in Vercel for Production and redeploy. Add DATABASE_URL to save changes."
      : "Set AGENCY_PASSWORD in .env and restart the server.";
    find("a").hidden = !meta.hosted;
    retry.hidden = false;
    return;
  }
  form.hidden = false;
  message.textContent = "Sign in to manage clients and scheduled posts.";
}
function failed() {
  message.textContent = "Couldn’t open the workspace. Try again.";
  retry.hidden = false;
}
retry.onclick = () => location.reload();
form.onsubmit = async (e) => {
  e.preventDefault();
  const button = find("form button");
  button.disabled = true;
  try {
    const r = await fetch("/api/login", {
      method: "POST",
      headers: { "x-sdm": "1", "content-type": "application/json" },
      body: JSON.stringify({ password: form.password.value }),
    });
    if (r.ok && (await r.json()).ok) {
      const deep = [
        "/analytics",
        "/clients",
        "/calendar",
        "/posts",
        "/approvals",
        "/connect",
        "/settings",
      ];
      return location.replace(
        deep.includes(location.pathname) ? location.pathname : "/dashboard",
      );
    }
    message.textContent =
      r.status === 429
        ? "Try again in a minute."
        : r.status === 401
          ? "Check your agency password."
          : "Sign-in unavailable.";
  } catch {
    failed();
  } finally {
    button.disabled = false;
  }
};
start().catch(failed);
