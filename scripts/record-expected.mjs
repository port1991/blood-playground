#!/usr/bin/env node
// Records the output of each committed example module into site/examples/expected.json.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const exDir = path.join(root, "site", "examples");
const { run } = require(path.join(root, "site", "wasi-host.js"));
const manifest = JSON.parse(fs.readFileSync(path.join(exDir, "index.json"), "utf8"));
const out = {};
for (const ex of manifest.examples) {
  const r = await run(fs.readFileSync(path.join(exDir, `${ex.id}.wasm`)));
  out[ex.id] = { stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode };
}
fs.writeFileSync(path.join(exDir, "expected.json"), JSON.stringify(out, null, 2) + "\n");
console.log("recorded", Object.keys(out).length);
