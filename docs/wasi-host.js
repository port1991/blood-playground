// Minimal WASI preview1 host for Blood programs compiled to wasm32-wasip1.
// Grants only fd_write (stdout/stderr capture) and proc_exit. No files, network, clock or randomness.
// Works in the browser (window.BloodWasi) and in Node (module.exports).
(function (root) {
  "use strict";
  var MAX_OUTPUT = 256 * 1024;

  function allowedImports(module) {
    return WebAssembly.Module.imports(module).map(function (i) { return i.module + "." + i.name; });
  }

  // Returns a promise of { stdout, stderr, exitCode, trap, imports, truncated, timedOut }.
  async function run(bytes, opts) {
    opts = opts || {};
    var module = bytes instanceof WebAssembly.Module ? bytes : await WebAssembly.compile(bytes);
    var imports = allowedImports(module);
    var bad = imports.filter(function (n) {
      return n !== "wasi_snapshot_preview1.fd_write" && n !== "wasi_snapshot_preview1.proc_exit";
    });
    if (bad.length) {
      return { stdout: "", stderr: "", exitCode: null, trap: "This program asks the host for capabilities the playground does not grant: " + bad.join(", "), imports: imports, truncated: false };
    }
    var dec = new TextDecoder("utf-8");
    var out = { 1: "", 2: "" };
    var truncated = false;
    var memory = null;
    function fd_write(fd, iovs, iovsLen, nwritten) {
      var dv = new DataView(memory.buffer);
      var total = 0;
      for (var i = 0; i < iovsLen; i++) {
        var ptr = dv.getUint32(iovs + i * 8, true);
        var len = dv.getUint32(iovs + i * 8 + 4, true);
        var key = fd === 2 ? 2 : 1;
        if (out[key].length < MAX_OUTPUT) {
          out[key] += dec.decode(new Uint8Array(memory.buffer, ptr, len), { stream: true });
        } else {
          truncated = true;
        }
        total += len;
      }
      dv.setUint32(nwritten, total, true);
      return 0;
    }
    function proc_exit(code) {
      var e = new Error("proc_exit");
      e.bloodExit = code;
      throw e;
    }
    var instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: { fd_write: fd_write, proc_exit: proc_exit } });
    memory = instance.exports.memory;
    var exitCode = 0, trap = null;
    try {
      instance.exports._start();
    } catch (e) {
      if (e && typeof e.bloodExit === "number") exitCode = e.bloodExit;
      else { trap = (e && e.message) ? e.message : String(e); exitCode = null; }
    }
    return { stdout: out[1], stderr: out[2], exitCode: exitCode, trap: trap, imports: imports, truncated: truncated };
  }

  var api = { run: run, allowedImports: allowedImports };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BloodWasi = api;
})(typeof self !== "undefined" ? self : this);
