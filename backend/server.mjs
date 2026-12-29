#!/usr/bin/env node
// Optional compile backend for the Blood Playground.
// Compiles one Blood source file to WebAssembly (wasm32-wasip1) and returns the module.
// It never runs the compiled program: the browser runs it in a tiny WASI host.
// Community-made; not affiliated with Anomaly. MIT License.
import http from "node:http";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "0.0.0.0";
const BLOOD = process.env.BLOOD_BIN || "blood";
const WORK_ROOT = process.env.WORK_ROOT || os.tmpdir();
const MAX_SOURCE_BYTES = Number(process.env.MAX_SOURCE_BYTES || 64 * 1024);
const COMPILE_TIMEOUT_MS = Number(process.env.COMPILE_TIMEOUT_MS || 30000);
const MAX_WASM_BYTES = 16 * 1024 * 1024;
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "https://port1991.github.io,http://localhost:8000,http://127.0.0.1:8000")
  .split(",").map((s) => s.trim()).filter(Boolean);
const MAX_QUEUE = Number(process.env.MAX_QUEUE || 8);
// Blood refuses a cache directory inside the package checkout, so HOME (where it keeps caches) is the work root, one level above each job dir.
const CACHE_HOME = process.env.BLOOD_CACHE_HOME || WORK_ROOT;

let compilerVersion = "blood";
let queue = Promise.resolve();
let queued = 0;

function corsHeaders(req) {
  const origin = req.headers.origin;
  const h = { Vary: "Origin" };
  if (origin && (ALLOWED_ORIGINS.includes("*") || ALLOWED_ORIGINS.includes(origin))) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type";
    h["Access-Control-Max-Age"] = "600";
  }
  return h;
}

function send(res, status, body, extra = {}) {
  const data = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra });
  res.end(data);
}

// Find `namespace x` declarations, ignoring line comments.
function namespaces(src) {
  const found = [];
  for (const line of src.split("\n")) {
    const code = line.replace(/\/\/.*$/, "");
    const m = /^\s*namespace\s+([A-Za-z_][A-Za-z0-9_.]*)/.exec(code);
    if (m && !found.includes(m[1])) found.push(m[1]);
  }
  return found;
}

const VALID_PKG = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;

function packageFile(name) {
  return `Package {\n    name: "${name}"\n    version: "0.1.0"\n    entry: "${name}.main"\n}\n`;
}

function runBlood(args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(BLOOD, args, {
      cwd,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
        HOME: CACHE_HOME,
        TMPDIR: cwd,
        LANG: "C.UTF-8",
        BLOOD_JOBS: process.env.BLOOD_JOBS || "2",
      },
    });
    let out = "", err = "", timedOut = false;
    const cap = (s, chunk) => (s.length < 64 * 1024 ? s + chunk.toString("utf8") : s);
    child.stdout.on("data", (c) => { out = cap(out, c); });
    child.stderr.on("data", (c) => { err = cap(err, c); });
    const timer = setTimeout(() => {
      timedOut = true;
      try { process.kill(-child.pid, "SIGKILL"); } catch {}
    }, COMPILE_TIMEOUT_MS);
    child.on("error", (e) => { clearTimeout(timer); resolve({ code: -1, out, err: err + String(e.message), timedOut }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, out, err, timedOut }); });
  });
}

async function compileOnce(source, pkg) {
  const dir = await fs.mkdtemp(path.join(WORK_ROOT, "blood-pg-"));
  try {
    await fs.writeFile(path.join(dir, "package.blood"), packageFile(pkg));
    await fs.writeFile(path.join(dir, "main.blood"), source);
    const r = await runBlood(["build", "--target", "wasm32-wasip1", "--release", "--offline", "-o", "out.wasm"], dir);
    if (r.timedOut) return { ok: false, timeout: true, diagnostics: `Compilation stopped after ${COMPILE_TIMEOUT_MS / 1000} seconds.` };
    if (r.code === 0) {
      const wasm = await fs.readFile(path.join(dir, "out.wasm"));
      if (wasm.length > MAX_WASM_BYTES) return { ok: false, diagnostics: "Compiled module is too large." };
      return { ok: true, wasm };
    }
    const text = (r.err + r.out).replace(/\x1b\[[0-9;]*m/g, "").trim();
    return { ok: false, diagnostics: text || `blood exited with code ${r.code}`, missingEntry: /expected exactly one build entry/.test(text) };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function compile(source) {
  const ns = namespaces(source);
  let candidates;
  let src = source;
  if (ns.length === 0) {
    src = "namespace playground\n\n" + source;
    candidates = ["playground"];
  } else {
    candidates = ns.filter((n) => VALID_PKG.test(n));
    if (candidates.includes("playground")) candidates = ["playground", ...candidates.filter((n) => n !== "playground")];
  }
  if (candidates.length === 0) return { ok: false, diagnostics: "No usable `namespace` declaration found." };
  let last = null;
  for (const pkg of candidates.slice(0, 4)) {
    const r = await compileOnce(src, pkg);
    if (r.ok || r.timeout || !r.missingEntry) return r;
    last = r;
  }
  return last;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error("too large"), { status: 413 })); req.pause(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const cors = corsHeaders(req);
  const url = new URL(req.url, "http://localhost");
  if (req.method === "OPTIONS") { res.writeHead(204, cors); res.end(); return; }
  if (req.method === "GET" && (url.pathname === "/health" || url.pathname === "/")) {
    send(res, 200, { ok: true, compiler: compilerVersion, target: "wasm32-wasip1" }, cors);
    return;
  }
  if (req.method === "POST" && url.pathname === "/compile") {
    let body;
    try { body = await readBody(req, MAX_SOURCE_BYTES + 4096); }
    catch (e) {
      send(res, e.status || 400, { ok: false, error: "Request too large." }, { ...cors, Connection: "close" });
      req.destroy();
      return;
    }
    let source;
    try {
      const json = JSON.parse(body.toString("utf8"));
      source = json.source;
    } catch { send(res, 400, { ok: false, error: "Body must be JSON: { \"source\": \"...\" }" }, cors); return; }
    if (typeof source !== "string" || source.trim() === "") { send(res, 400, { ok: false, error: "Missing source." }, cors); return; }
    if (Buffer.byteLength(source, "utf8") > MAX_SOURCE_BYTES) { send(res, 413, { ok: false, error: "Source too large." }, cors); return; }
    if (source.includes("\0")) { send(res, 400, { ok: false, error: "Source contains a NUL byte." }, cors); return; }
    if (queued >= MAX_QUEUE) { send(res, 503, { ok: false, error: "Backend busy, try again shortly." }, cors); return; }
    queued++;
    const job = queue.then(() => compile(source));
    queue = job.catch(() => {});
    try {
      const r = await job;
      if (r.ok) send(res, 200, { ok: true, wasm: r.wasm.toString("base64"), compiler: compilerVersion }, cors);
      else send(res, 200, { ok: false, diagnostics: r.diagnostics, compiler: compilerVersion }, cors);
    } catch (e) {
      send(res, 500, { ok: false, error: "Internal error." }, cors);
    } finally {
      queued--;
    }
    return;
  }
  send(res, 404, { ok: false, error: "Not found." }, cors);
});

server.requestTimeout = 60000;
server.headersTimeout = 15000;

async function main() {
  const v = await new Promise((resolve) => {
    const c = spawn(BLOOD, ["--version"], { stdio: ["ignore", "pipe", "pipe"] });
    let s = "";
    c.stdout.on("data", (d) => { s += d; });
    c.on("close", () => resolve(s.trim()));
    c.on("error", () => resolve(""));
  });
  if (!v) { console.error(`Could not run ${BLOOD} --version`); process.exit(1); }
  compilerVersion = v.replace(/\s*\(.*\)\s*$/, "");
  await fs.mkdir(WORK_ROOT, { recursive: true });
  server.listen(PORT, HOST, () => console.log(`blood-playground backend on ${HOST}:${PORT} (${compilerVersion})`));
}
main();
