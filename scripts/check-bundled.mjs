#!/usr/bin/env node
// Runs each committed example module (site/examples/<id>.wasm) through the playground's WASI host
// and compares stdout, stderr and exit code with site/examples/expected.json. Needs only Node.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const exDir = path.join(root, "site", "examples");
const { run } = require(path.join(root, "site", "wasi-host.js"));
const manifest = JSON.parse(fs.readFileSync(path.join(exDir, "index.json"), "utf8"));
const expected = JSON.parse(fs.readFileSync(path.join(exDir, "expected.json"), "utf8"));
let failures = 0;
for (const ex of manifest.examples) {
  const r = await run(fs.readFileSync(path.join(exDir, `${ex.id}.wasm`)));
  const e = expected[ex.id];
  const ok = e && r.stdout === e.stdout && r.stderr === e.stderr && r.exitCode === e.exitCode;
  console.log(`${ok ? "PASS" : "FAIL"} ${ex.id}`);
  if (!ok) failures++;
}
process.exit(failures ? 1 : 0);
