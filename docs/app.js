/* Blood Playground front end. Community-made; not affiliated with Anomaly. */
(function () {
  "use strict";
  var RUN_TIMEOUT_MS = 5000;
  var BACKEND_KEY = "blood-playground-backend";
  var REPO = "https://github.com/port1991/blood-playground";

  var editor = CodeMirror.fromTextArea(document.getElementById("code"), {
    mode: "blood",
    lineNumbers: true,
    indentUnit: 4,
    tabSize: 4,
    indentWithTabs: false,
    matchBrackets: false,
    viewportMargin: Infinity
  });
  editor.setOption("extraKeys", {
    "Ctrl-Enter": run, "Cmd-Enter": run,
    Tab: function (cm) { if (cm.somethingSelected()) cm.indentSelection("add"); else cm.replaceSelection("    ", "end"); }
  });

  var $ = function (id) { return document.getElementById(id); };
  var output = $("output"), notice = $("notice"), status = $("status");
  var examples = [];
  var currentExample = null;

  // ---------- share links: code lives in the URL hash ----------
  function b64urlEncode(str) {
    var bytes = new TextEncoder().encode(str), bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlDecode(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = atob(s), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }
  async function encodeHash(src) {
    if (typeof CompressionStream === "function") {
      try {
        var cs = new Blob([new TextEncoder().encode(src)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
        var buf = new Uint8Array(await new Response(cs).arrayBuffer());
        var bin = "";
        for (var i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
        return "#z=" + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      } catch (e) { /* fall through */ }
    }
    return "#c=" + b64urlEncode(src);
  }
  async function decodeHash(hash) {
    if (hash.indexOf("#c=") === 0) return b64urlDecode(hash.slice(3));
    if (hash.indexOf("#z=") === 0) {
      var s = hash.slice(3).replace(/-/g, "+").replace(/_/g, "/");
      while (s.length % 4) s += "=";
      var bin = atob(s), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return await new Response(ds).text();
    }
    return null;
  }

  // ---------- output helpers ----------
  function clearOutput() { output.textContent = ""; notice.classList.add("hidden"); notice.textContent = ""; }
  function add(text, cls) {
    var span = document.createElement("span");
    if (cls) span.className = cls;
    span.textContent = text;
    output.appendChild(span);
  }
  function setStatus(t) { status.textContent = t || ""; }

  function showResult(result, how) {
    if (result.stdout) add(result.stdout);
    if (result.stderr) add(result.stderr, "stderr");
    if (result.truncated) add("\n[output truncated]\n", "meta");
    if (result.timedOut) {
      add("\nStopped: the program ran longer than " + (RUN_TIMEOUT_MS / 1000) + " seconds.\n", "err");
    } else if (result.trap) {
      add("\nProgram crashed: " + result.trap + "\n", "err");
    } else if (result.exitCode !== 0) {
      add("\nProgram exited with code " + result.exitCode + (result.exitCode === 101 ? " (Blood trap, e.g. division by zero, overflow or a failed bounds check)" : "") + "\n", "err");
    }
    if (!result.stdout && !result.stderr && !result.trap && !result.timedOut && result.exitCode === 0) add("(no output)\n", "meta");
    add("\n" + how + "\n", "meta");
  }

  // ---------- run wasm in a worker with a timeout ----------
  function runWasm(bytes) {
    return new Promise(function (resolve) {
      var worker;
      try { worker = new Worker("runner-worker.js"); } catch (e) {
        BloodWasi.run(bytes).then(resolve, function (err) { resolve({ stdout: "", stderr: "", exitCode: null, trap: String(err.message || err) }); });
        return;
      }
      var timer = setTimeout(function () {
        worker.terminate();
        resolve({ stdout: "", stderr: "", exitCode: null, trap: null, timedOut: true });
      }, RUN_TIMEOUT_MS);
      worker.onmessage = function (ev) {
        clearTimeout(timer); worker.terminate();
        if (ev.data.ok) resolve(ev.data.result);
        else resolve({ stdout: "", stderr: "", exitCode: null, trap: ev.data.error });
      };
      worker.onerror = function (ev) {
        clearTimeout(timer); worker.terminate();
        resolve({ stdout: "", stderr: "", exitCode: null, trap: ev.message || "worker error" });
      };
      worker.postMessage(bytes);
    });
  }

  function normalize(s) { return s.replace(/\r\n/g, "\n").replace(/\s+$/, ""); }

  function matchingExample(src) {
    var n = normalize(src);
    for (var i = 0; i < examples.length; i++) if (normalize(examples[i].source) === n) return examples[i];
    return null;
  }

  function backendUrl() {
    try { return (localStorage.getItem(BACKEND_KEY) || "").trim().replace(/\/+$/, ""); } catch (e) { return ""; }
  }

  function showBackendNotice() {
    notice.classList.remove("hidden");
    notice.innerHTML = "";
    var p = document.createElement("p");
    p.innerHTML = "<strong>Run needs a backend for edited code.</strong> This page is static (GitHub Pages). The Blood compiler is a native program that also needs Clang, so it cannot run inside the browser. The bundled examples run here from WebAssembly that was compiled ahead of time with Blood 0.0.26, but once you change the code it has to be compiled again.";
    notice.appendChild(p);
    var p2 = document.createElement("p");
    p2.innerHTML = "To run your own code you can:";
    notice.appendChild(p2);
    var ul = document.createElement("ul");
    var li1 = document.createElement("li");
    li1.innerHTML = "Self-host the small sandboxed compile backend from this repo, then enter its URL under <em>Backend</em>. <a href=\"" + REPO + "#self-hosting-the-compile-backend\">How to self-host</a>.";
    var li2 = document.createElement("li");
    li2.textContent = "Or copy the code and run it locally with the Blood toolchain:";
    var pre = document.createElement("pre");
    pre.textContent = "blood run main.blood";
    li2.appendChild(pre);
    ul.appendChild(li1); ul.appendChild(li2);
    notice.appendChild(ul);
    var b = document.createElement("button");
    b.textContent = "Copy code";
    b.onclick = copyCode;
    notice.appendChild(b);
  }

  async function run() {
    var src = editor.getValue();
    clearOutput();
    $("run").disabled = true;
    setStatus("Running…");
    try {
      var ex = matchingExample(src);
      var backend = backendUrl();
      if (ex && !backend) {
        var resp = await fetch("examples/" + ex.id + ".wasm");
        if (!resp.ok) throw new Error("Could not load the precompiled example (" + resp.status + ")");
        var bytes = await resp.arrayBuffer();
        var result = await runWasm(bytes);
        showResult(result, "Ran the unchanged example \"" + ex.title + "\" from WebAssembly compiled ahead of time with Blood " + (ex.compiler || "0.0.26") + ", entirely in your browser.");
        setStatus(result.timedOut ? "Stopped" : "Done");
        return;
      }
      if (!backend) {
        showBackendNotice();
        setStatus("Not run");
        return;
      }
      var r;
      try {
        r = await fetch(backend + "/compile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ source: src })
        });
      } catch (e) {
        add("Could not reach the backend at " + backend + ".\n", "err");
        add("Check that it is running and that the browser allows this page to call it.\n", "meta");
        setStatus("Backend unreachable");
        return;
      }
      var data;
      try { data = await r.json(); } catch (e) { data = null; }
      if (!data) { add("The backend returned an unreadable response (HTTP " + r.status + ").\n", "err"); setStatus("Error"); return; }
      if (!data.ok) {
        add(data.diagnostics || data.error || "Compilation failed.", "err");
        add("\nCompiled by " + (data.compiler || "the backend") + ".\n", "meta");
        setStatus("Compile error");
        return;
      }
      var bin = atob(data.wasm), arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      var res = await runWasm(arr.buffer);
      showResult(res, "Compiled by your backend (" + (data.compiler || "Blood") + ", target wasm32-wasip1) and ran in your browser.");
      setStatus(res.timedOut ? "Stopped" : "Done");
    } catch (e) {
      add("Error: " + (e && e.message ? e.message : e) + "\n", "err");
      setStatus("Error");
    } finally {
      $("run").disabled = false;
    }
  }

  async function copyCode() {
    try { await navigator.clipboard.writeText(editor.getValue()); setStatus("Code copied"); }
    catch (e) { editor.focus(); editor.execCommand && editor.execCommand("selectAll"); setStatus("Press Ctrl/Cmd+C to copy"); }
  }

  async function share() {
    var hash = await encodeHash(editor.getValue());
    var url = location.origin + location.pathname + hash;
    history.replaceState(null, "", hash);
    try { await navigator.clipboard.writeText(url); setStatus("Share link copied"); }
    catch (e) { prompt("Copy this link:", url); }
  }

  function download() {
    var blob = new Blob([editor.getValue()], { type: "text/plain" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "main.blood";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  function loadExample(id, andRun) {
    var ex = examples.filter(function (e) { return e.id === id; })[0];
    if (!ex) return;
    currentExample = ex;
    editor.setValue(ex.source);
    $("examples").value = id;
    $("exampleNote").textContent = ex.title;
    if (location.hash) history.replaceState(null, "", location.pathname);
    clearOutput(); setStatus("");
    if (andRun) run();
  }

  // ---------- backend panel ----------
  function refreshBackendState() {
    var b = backendUrl();
    $("backendState").textContent = b ? "Using " + b : "No backend set";
    $("backendBtn").textContent = b ? "Backend ✓" : "Backend";
  }

  // ---------- start ----------
  async function init() {
    var manifest = await (await fetch("examples/index.json")).json();
    examples = await Promise.all(manifest.examples.map(async function (e) {
      var source = await (await fetch("examples/" + e.id + ".blood")).text();
      return Object.assign({}, e, { source: source, compiler: manifest.compiler });
    }));
    var sel = $("examples");
    var ph = document.createElement("option");
    ph.value = ""; ph.textContent = "Choose…";
    sel.appendChild(ph);
    var cards = $("cards");
    examples.forEach(function (e) {
      var o = document.createElement("option");
      o.value = e.id; o.textContent = e.title;
      sel.appendChild(o);
      var c = document.createElement("button");
      c.className = "card";
      var s = document.createElement("strong"); s.textContent = e.title;
      var d = document.createElement("span"); d.textContent = e.description;
      c.appendChild(s); c.appendChild(d);
      c.onclick = function () { loadExample(e.id, true); window.scrollTo({ top: 0, behavior: "smooth" }); };
      cards.appendChild(c);
    });
    sel.onchange = function () { if (sel.value) loadExample(sel.value, false); };

    var shared = null;
    try { shared = await decodeHash(location.hash); } catch (e) { shared = null; }
    if (shared !== null) {
      editor.setValue(shared);
      $("exampleNote").textContent = "shared code";
    } else {
      loadExample(examples[0].id, false);
    }

    editor.on("change", function () {
      var ex = matchingExample(editor.getValue());
      $("exampleNote").textContent = ex ? ex.title : (currentExample ? "edited" : "");
    });

    $("run").onclick = run;
    $("share").onclick = share;
    $("copy").onclick = copyCode;
    $("download").onclick = download;
    $("backendBtn").onclick = function () {
      $("backendPanel").classList.toggle("hidden");
      $("backendUrl").value = backendUrl();
    };
    $("backendSave").onclick = function () {
      var v = $("backendUrl").value.trim();
      try { if (v) localStorage.setItem(BACKEND_KEY, v); else localStorage.removeItem(BACKEND_KEY); } catch (e) {}
      refreshBackendState();
    };
    $("backendClear").onclick = function () {
      try { localStorage.removeItem(BACKEND_KEY); } catch (e) {}
      $("backendUrl").value = "";
      refreshBackendState();
    };
    refreshBackendState();
    window.bloodPlayground = { editor: editor, run: run, examples: examples, encodeHash: encodeHash, decodeHash: decodeHash };
  }
  init().catch(function (e) { add("Could not load the playground: " + e.message, "err"); });
})();
