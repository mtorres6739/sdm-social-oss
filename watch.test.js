import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";

async function until(check) {
  const end = Date.now() + 10000;
  while (!check()) {
    assert.ok(Date.now() < end, "Timed out waiting for test watcher");
    await delay(40);
  }
}

test(
  "a burst queues one rerun; SIGTERM to the watcher stops its active process group",
  { skip: process.platform === "win32", timeout: 30000 },
  async (t) => {
    const cwd = mkdtempSync(path.join(tmpdir(), "sdm-watch-"));
    const file = (name) => path.join(cwd, name);
    for (const dir of ["client/public", "api", "fixtures", "certs"])
      mkdirSync(file(dir), { recursive: true });
    const helper = new URL("./fixtures/isolated-api.mjs", import.meta.url).href;
    // Run only this synthetic worker. The first run stays open until the
    // changes have settled; the second is interrupted while its API is live.
    writeFileSync(
      file("sample.test.js"),
      `
    const fs = require("node:fs");
    require("node:test")("replaceable worker",async t=>{
      fs.writeFileSync("busy","",{flag:"wx"});
      const {testApi}=await import(${JSON.stringify(helper)});
      const api=await testApi(process.cwd());
      t.after(async()=>{await api.stop();fs.unlinkSync("busy")});
      fs.appendFileSync("started",JSON.stringify([process.ppid,process.pid,api.child.pid])+"\\n");
      const end=Date.now()+15000;
      while(!fs.existsSync("release") && Date.now()<end) await new Promise(r=>setTimeout(r,50));
      if(fs.existsSync("release"))fs.unlinkSync("release");
    });
  `,
    );
    const child = spawn(process.execPath, [path.resolve("watch-tests.mjs")], {
      cwd,
      env: { PATH: process.env.PATH },
      stdio: ["ignore", "pipe", "inherit"],
    });
    let log = "";
    child.stdout.on("data", (data) => {
      log += data;
    });
    const closed = once(child, "close");
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await closed;
      rmSync(cwd, { recursive: true, force: true });
    });
    const starts = () =>
      existsSync(file("started"))
        ? readFileSync(file("started"), "utf8").trim().split("\n")
        : [];
    await until(() => starts().length === 1);
    for (let i = 0; i < 5; i++)
      writeFileSync(file("client/app.jsx"), String(i));
    await delay(500);
    assert.equal(log.split("[watch] Running").length - 1, 1);
    writeFileSync(file("release"), "");
    await until(() => starts().length === 2);
    assert.match(log, /\[watch\] Passed/);
    assert.doesNotMatch(log, /\[watch\] Failed/);
    const pids = JSON.parse(starts()[1]);
    child.kill("SIGTERM");
    assert.deepEqual(await closed, [0, null]);
    await until(() =>
      pids.every((pid) => {
        try {
          process.kill(pid, 0);
          return false;
        } catch (error) {
          return error.code === "ESRCH";
        }
      }),
    );
  },
);

// Simulate resource exhaustion only in the synthetic watcher, never in
// its test workers or other tools. Inert native handles cannot report edits.
for (const mode of ["startup", "runtime"])
  test(
    "source polling survives " +
      mode +
      " watch failure and ignores unrelated paths",
    { skip: process.platform === "win32", timeout: 30000 },
    async (t) => {
      const cwd = mkdtempSync(path.join(tmpdir(), "sdm-watch-poll-"));
      const file = (name) => path.join(cwd, name);
      for (const dir of [
        "client/public",
        "api",
        "fixtures",
        "certs",
        "private",
        "plugins",
        "node_modules",
        "dist",
      ])
        mkdirSync(file(dir), { recursive: true });
      writeFileSync(
        file("failure.cjs"),
        `
      const fs=require("node:fs"),{EventEmitter}=require("node:events");
      const handles=[];
      const error=()=>Object.assign(new Error("watch"),{code:"EMFILE"});
      fs.watch=(dir)=>{
        if(dir==="client"&&${JSON.stringify(mode)}==="startup")throw error();
        const h=new EventEmitter();
        handles.push(h);
        h.close=()=>fs.appendFileSync("closed",dir+"\\n");
        return h;
      };
      require("node:module").syncBuiltinESMExports();
      if(${JSON.stringify(mode)}==="runtime"){
        const timer=setInterval(()=>{
          if(!fs.existsSync("started"))return;
          clearInterval(timer);
          for(const h of handles)h.emit("error",error());
        },30);
      }
    `,
      );
      writeFileSync(
        file("sample.test.js"),
        `
      const fs=require("node:fs");
      require("node:test")("polling worker",async()=>{
        fs.writeFileSync("busy","",{flag:"wx"});
        fs.appendFileSync("started","1");
        const deadline=Date.now()+15000;
        while(!fs.existsSync("release")){
          if(Date.now()>=deadline)throw Error("Unreleased synthetic worker");
          await new Promise(done=>setTimeout(done,50));
        }
        fs.unlinkSync("busy");
      });
    `,
      );
      const worker = spawn(
        process.execPath,
        ["--require", file("failure.cjs"), path.resolve("watch-tests.mjs")],
        {
          cwd,
          env: { PATH: process.env.PATH },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      let log = "";
      for (const stream of [worker.stdout, worker.stderr])
        stream.on("data", (data) => (log += data));
      const closed = once(worker, "close");
      t.after(async () => {
        if (worker.exitCode === null && worker.signalCode === null)
          worker.kill();
        await closed;
        rmSync(cwd, { force: true, recursive: true });
      });
      const count = (label) => log.split(label).length - 1;
      await until(
        () =>
          existsSync(file("started")) &&
          log.includes("polling source metadata"),
      );
      assert.equal(
        readFileSync(file("closed"), "utf8").trim().split("\n").length,
        mode === "runtime" ? 6 : 2,
      );
      for (let i = 0; i < 5; i++)
        writeFileSync(file("api/route.js"), String(i));
      await delay(1600);
      assert.equal(count("[watch] Running"), 1);
      writeFileSync(file("release"), "");
      await until(() => count("[watch] Passed") === 2);
      // Neither an individual linked file nor an intermediate symlink
      // leading to an otherwise watched subdirectory can add a source.
      rmSync(file("client"), { recursive: true });
      mkdirSync(file("private/public"));
      symlinkSync(file("private"), file("client"), "dir");
      symlinkSync(file("private/x.json"), file("api/linked.json"));
      for (const target of [
        "private/public/icon.svg",
        ".env.json",
        "dist/x.js",
        "private/x.json",
        "plugins/x.js",
        "node_modules/x.js",
        "api/tmp.log",
      ])
        writeFileSync(file(target), "ignored");
      await delay(1600);
      assert.equal(count("[watch] Running"), 2);
      writeFileSync(
        file("new.test.js"),
        'require("node:test")("found by polling",()=>{});',
      );
      await until(() => count("[watch] Passed") === 3);
      assert.ok(log.includes("found by polling"));
      assert.equal(count("polling source metadata"), 1);
      assert.equal(count("[watch] Failed"), 0);
      assert.equal(readFileSync(file("started"), "utf8"), "111");
      worker.kill("SIGTERM");
      assert.deepEqual(await closed, [0, null]);
    },
  );
