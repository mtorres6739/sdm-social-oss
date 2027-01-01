import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

const local = fileURLToPath(new URL("../server.js", import.meta.url));
const mocks = fileURLToPath(new URL("./providers.mjs", import.meta.url));
const api = new URL("../api/sdm.js", import.meta.url).href;

// Each test gets fresh storage, a loopback-only ephemeral port and no live
// provider credentials. The IPC channel closes even if watch mode kills the
// test before its teardown runs.
export async function testApi(
  cwd,
  {
    hosted = false,
    mockStore = false,
    localPreview = false,
    password = "temporary-test",
    pauseFirstImage = false,
    matching = false,
    traceProviders = false,
    delivery = false,
    pauseSync = false,
  } = {},
) {
  const entry = hosted
    ? [
        "--input-type=module",
        "-e",
        `
    import {createServer} from "node:http";
    import handler from ${JSON.stringify(api)};
    const server=createServer(handler).listen(0,"127.0.0.1",()=>console.log(server.address().port));
  `,
      ]
    : [local, "--loopback", ...(localPreview ? ["--preview"] : [])];
  const store = mockStore
    ? ["--import", new URL("./mock-store.mjs", import.meta.url).href]
    : [];
  const child = spawn(
    process.execPath,
    ["--import", mocks, ...store, ...entry],
    {
      cwd,
      env: {
        PATH: process.env.PATH,
        NODE_ENV: localPreview ? "development" : "production",
        AGENCY_PASSWORD: localPreview ? "" : password,
        PORT: "0",
        ...(matching
          ? { SDM_MATCHING_FIXTURE: "1", ZERNIO_API_KEY: "test-private-key" }
          : {}),
        ...(pauseSync ? { SDM_TEST_SYNC_GATE: "1" } : {}),
        ...(delivery
          ? { SDM_DELIVERY: "1", ZERNIO_API_KEY: "test-private-key" }
          : {}),
        ...(traceProviders ? { SDM_TEST_TRACE: "1" } : {}),
        ...(pauseFirstImage ? { SDM_TEST_IMAGE_GATE: "1" } : {}),
        ...(hosted ? { VERCEL: "1" } : {}),
        ...(mockStore
          ? { DATABASE_URL: "postgres://fixture.invalid/sdm" }
          : {}),
      },
      stdio: ["ignore", "pipe", "inherit", "ipc"],
    },
  );
  const exited = once(child, "exit");
  async function stop() {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  }
  try {
    const [chunk] = await Promise.race([
      once(child.stdout, "data", { signal: AbortSignal.timeout(10000) }),
      exited.then(([code, signal]) => {
        throw Error("Isolated API exited before startup: " + (signal ?? code));
      }),
    ]);
    const match = String(chunk)
      .trim()
      .match(
        hosted
          ? /^(\d+)$/
          : /^SDM Social listening at http:\/\/localhost:(\d+)\/$/,
      );
    if (!match || !Number(match[1])) throw Error("No test API port reported");
    return { port: Number(match[1]), stop, child };
  } catch (error) {
    await stop();
    throw error;
  }
}
