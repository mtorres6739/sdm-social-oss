import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

// A restored workspace may include the project and its build but no npm cache.
const { dependencies } = JSON.parse(readFileSync("package.json", "utf8"));
if (
  Object.keys(dependencies).some(
    (name) => !existsSync(`node_modules/${name}/package.json`),
  )
) {
  const locked = existsSync("package-lock.json");
  console.log("Restoring SDM Social dependencies…");
  execFileSync(
    process.execPath,
    [
      process.env.npm_execpath,
      ...(locked ? ["ci"] : ["install", "--package-lock=false"]),
      "--no-fund",
      "--no-audit",
    ],
    { stdio: "inherit" },
  );
}
