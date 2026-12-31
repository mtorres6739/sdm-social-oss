// Serialize full runs: Node's built-in test watcher can kill an integration
// worker in the middle of a save, and can't see its separately spawned API.
import { spawn } from "node:child_process";
import { lstatSync, readdirSync, watch } from "node:fs";
import { join } from "node:path";

let timer;
let pending = true;
let runner;
let stopping = false;
const grouped = process.platform !== "win32";
function run() {
  if (stopping || runner || !pending || timer) return;
  pending = false;
  console.log("[watch] Running isolated tests");
  runner = spawn(
    process.execPath,
    ["--test", "--test-reporter=spec", "*.test.js"],
    {
      stdio: "inherit",
      detached: grouped,
    },
  );
  runner.on("error", (error) => console.error(error.message));
  runner.once("close", (code) => {
    runner = undefined;
    if (stopping) return;
    console.log(code === 0 ? "[watch] Passed" : "[watch] Failed");
    run();
  });
}
const sourceFile = (name) =>
  !name.startsWith(".") && /\.(?:m?jsx?|css|html|svg|crt|json)$/.test(name);
function changed(_event, file) {
  if (stopping) return;
  if (file && !sourceFile(file)) return;
  pending = true;
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = undefined;
    run();
  }, 300);
}
// Watch only source folders; ignore build products and private storage.
const folders = [".", "api", "client", "client/public", "certs", "fixtures"];
const sources = [];
let polling;
// Only metadata for direct source files. Never walk the checkout or read
// client state, generated output, credentials or linked file contents.
function sourceDirectory(folder) {
  // Check each ancestor: client/public must not cross a linked client.
  let root = ".";
  for (const part of folder.split("/")) {
    root = join(root, part);
    if (!lstatSync(root, { throwIfNoEntry: false })?.isDirectory())
      return false;
  }
  return true;
}
function signature() {
  const rows = [];
  for (const folder of folders) {
    if (!sourceDirectory(folder)) continue;
    for (const name of readdirSync(folder).filter(sourceFile).sort()) {
      const path = join(folder, name);
      const stat = lstatSync(path, { throwIfNoEntry: false });
      if (stat?.isFile())
        rows.push([path, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs]);
    }
  }
  return JSON.stringify(rows);
}
let unavailable = false;
function snapshot() {
  try {
    const next = signature();
    if (unavailable) console.log("[watch] Source scan recovered");
    unavailable = false;
    return next;
  } catch (error) {
    if (!unavailable)
      console.warn("[watch] Source scan unavailable; retrying", error.code);
    unavailable = true;
    return null;
  }
}
// Capture before subscribing: a source edit may precede a delayed native
// error. Every poll uses the same debounce and single-run queue as watch().
let baseline = snapshot();
function fallback(error) {
  if (stopping || polling) return;
  for (const source of sources.splice(0)) source.close();
  console.warn(
    "[watch] Directory notifications unavailable; polling source metadata",
    error.code,
  );
  polling = setInterval(() => {
    const next = snapshot();
    if (next === null || next === baseline) return;
    baseline = next;
    changed();
  }, 1000);
}
for (const dir of folders) {
  try {
    if (!sourceDirectory(dir)) {
      fallback({ code: "SOURCE_DIRECTORY_UNAVAILABLE" });
      break;
    }
    sources.push(watch(dir, changed).on("error", fallback));
  } catch (error) {
    fallback(error);
    break;
  }
}

function shutdown() {
  if (stopping) return;
  stopping = true;
  clearTimeout(timer);
  clearInterval(polling);
  for (const source of sources) source.close();
  if (!runner?.pid) return;
  // Target only our own detached process group. The runner's close event
  // keeps the watcher alive until the active run has exited.
  try {
    if (grouped) process.kill(-runner.pid, "SIGTERM");
    else runner.kill();
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
run();
