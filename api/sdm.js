// Vercel routes the API and protected media here, leaving Vite assets on the CDN.
// Configure PostgreSQL before server.js creates the pool.
import "../database-tls.js";
import app from "../server.js";
import { serve } from "../hosted.js";

export default function handler(req, res) {
  const url = new URL(req.url, "https://sdm.invalid");
  const target = url.searchParams.get("__sdm_path");
  url.searchParams.delete("__sdm_path");
  if (target) url.searchParams.delete("path");
  if (
    url.pathname === "/api/sdm" &&
    target &&
    /^(?:api|media)\/[a-zA-Z0-9_./-]+$/.test(target) &&
    !target.includes("..")
  ) {
    url.pathname = "/" + target;
  }
  req.url = url.pathname + url.search;
  req.originalUrl = req.url;
  return serve(req, res, app);
}
