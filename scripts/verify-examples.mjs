#!/usr/bin/env node
// Verifies every bundled example:
//  1. compiles it with the real Blood compiler (BLOOD_BIN, default "blood") to wasm32-wasip1,
//  2. runs that fresh module and the committed site/examples/<id>.wasm through the playground's own WASI host,
//  3. checks both outputs and exit codes match site/examples/expected.json.
// Usage: BLOOD_BIN=/path/to/blood node scripts/verify-examples.mjs
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const exDir = path.join(root, "site", "examples");
const { run } = require(path.join(root, "site", "wasi-host.js"));
const BLOOD = process.env.BLOOD_BIN || "blood";
const manifest = JSON.parse(fs.readFileSync(path.join(exDir, "index.json"), "utf8"));
const expected = JSON.parse(fs.readFileSync(path.join(exDir, "expected.json"), "utf8"));
const version = execFileSync(BLOOD, ["--version"]).toString().trim();
console.log(`compiler: ${version}`);

let failures = 0;
for (const ex of manifest.examples) {
  const src = fs.readFileSync(path.join(exDir, `${ex.id}.blood`), "utf8");
  const ns = (/^\s*namespace\s+([A-Za-z_][A-Za-z0-9_.]*)/m.exec(src) || [])[1] || "playground";
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blood-verify-"));
  fs.writeFileSync(path.join(dir, "package.blood"), `Package {\n    name: "${ns}"\n    version: "0.1.0"\n    entry: "${ns}.main"\n}\n`);
  fs.writeFileSync(path.join(dir, "main.blood"), src);
  let fresh;
  try {
    execFileSync(BLOOD, ["build", "--target", "wasm32-wasip1", "--release", "--offline", "-o", "out.wasm"], { cwd: dir, stdio: "pipe" });
    fresh = await run(fs.readFileSync(path.join(dir, "out.wasm")));
  } catch (e) {
    console.log(`FAIL ${ex.id}: does not compile\n${e.stderr ? e.stderr.toString() : e.message}`);
    failures++;
    fs.rmSync(dir, { recursive: true, force: true });
    continue;
  }
  fs.rmSync(dir, { recursive: true, force: true });
  const committed = await run(fs.readFileSync(path.join(exDir, `${ex.id}.wasm`)));
  const exp = expected[ex.id];
  const ok = exp && fresh.exitCode === 0 && committed.exitCode === 0 && fresh.stdout === exp.stdout && committed.stdout === exp.stdout && fresh.stderr === exp.stderr && committed.stderr === exp.stderr;
  console.log(`${ok ? "PASS" : "FAIL"} ${ex.id}`);
  if (!ok) {
    failures++;
    console.log("  expected:", JSON.stringify(exp));
    console.log("  fresh:   ", JSON.stringify({ stdout: fresh.stdout, stderr: fresh.stderr, exit: fresh.exitCode }));
    console.log("  bundled: ", JSON.stringify({ stdout: committed.stdout, stderr: committed.stderr, exit: committed.exitCode }));
  }
}
console.log(failures ? `${failures} example(s) failed` : `All ${manifest.examples.length} examples compile with ${version.split(" (")[0]} and match their recorded output.`);
process.exit(failures ? 1 : 0);
