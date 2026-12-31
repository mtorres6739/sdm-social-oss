// Stops client data, credentials and generated files from being committed.
// It checks names and obvious key formats; CI also runs a full secret scan.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";

const files = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  { encoding: "utf8" },
)
  .split("\0")
  .filter((file) => file && existsSync(file));
const blocked = [
  [/^(private|plugins|dist)\//, "private or generated folder"],
  [/^index\.html$/, "generated practice page"],
  [/(^|\/)\.env(?!\.example$)/, "environment file"],
  [/\.(pem|key|p12|sqlite|dump|csv)$/i, "key or data export"],
  [
    /(^|\/)(access|state|import|brands|aliases)\.json(\.gz)?$/,
    "saved workspace data",
  ],
];
const secrets = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key"],
  [/\b(AKIA|ASIA)[A-Z0-9]{16}\b/, "AWS access key"],
  [
    /postgres(?:ql)?:\/\/[^\s:/"']+:[^\s@"']+@(?!localhost|127\.0\.0\.1|[a-z.]*example\.)/,
    "database password",
  ],
];
const problems = [];
for (const file of files) {
  for (const [pattern, reason] of blocked)
    if (pattern.test(file)) problems.push(file + ": " + reason);
  if (statSync(file).size > 1_000_000)
    problems.push(file + ": larger than 1 MB");
  const text = readFileSync(file, "utf8");
  for (const [pattern, reason] of secrets)
    if (pattern.test(text)) problems.push(file + ": looks like a " + reason);
}
if (problems.length) {
  console.error("Don't publish these:\n- " + problems.join("\n- "));
  process.exit(1);
}
console.log(
  files.length + " files checked. No private files or obvious secrets.",
);
