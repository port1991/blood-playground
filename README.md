# Blood Playground

**Live: https://port1991.github.io/blood-playground/**

Try the [Blood programming language](https://github.com/anomalyco/blood) in your browser: a code editor with Blood syntax highlighting, an examples gallery, and share-by-link.

> **Community-made.** This is an unofficial project by MadScientist (Zatoshi.dev). It is not affiliated with, endorsed by, or supported by Anomaly, the makers of Blood.

Pinned to **Blood 0.0.26**.

## What works, honestly

| What you do | What happens |
| --- | --- |
| Pick a bundled example and press **Run** without changing it | **Runs in your browser.** Each example ships as WebAssembly that was compiled ahead of time with the official Blood 0.0.26 compiler (`wasm32-wasip1`). The page runs it in a tiny WASI host that only lets it print and exit. |
| Edit the code (or open a shared link with your own code) and press **Run**, with no backend set | **Does not run.** The page says *"Run needs a backend for edited code"*, explains how to self-host the backend, and offers **Copy code**. It never shows made-up output. |
| Edit the code and press **Run**, with a self-hosted backend URL set under **Backend** | **Runs.** The backend compiles your code with the real Blood compiler to WebAssembly and sends the module back; your browser runs it. |

Why edited code needs a backend: Blood programs *can* be compiled to WebAssembly, but the Blood compiler itself is a native program that calls Clang and `wasm-ld`. It is not published as WebAssembly, so a static GitHub Pages site cannot compile new code by itself. No public backend is deployed for this site.

## Features

- CodeMirror 5 editor with a Blood mode (keywords follow the official [blood-textmate](https://github.com/anomalyco/blood-textmate) grammar), line numbers, Tab = 4 spaces, Ctrl/Cmd+Enter to run.
- Examples dropdown and gallery: Hello world, FizzBuzz, Loops, Structs, Enums and match, Vectors, Option, Errors (`fails` / `try` / `catch`), and a tiny text game.
- Share link: the code is stored in the URL hash (deflate-compressed when the browser supports it). Nothing is uploaded.
- Copy code and Download `.blood`.
- Programs that loop forever are stopped after 5 seconds. Traps (exit code 101) are reported.

## Verified examples

Every example was compiled with the official Blood 0.0.26 release (SHA-256 checked against the published `SHA256SUMS.txt`) and run. To re-check with a local Blood 0.0.26:

```sh
BLOOD_BIN=/path/to/blood node scripts/verify-examples.mjs   # recompiles each example and compares output
node scripts/check-bundled.mjs                             # runs the committed .wasm files (Node only)
```

To rebuild the bundled modules after changing an example, compile it with
`blood build --target wasm32-wasip1 --release -o site/examples/<id>.wasm` inside a package whose name matches the file's `namespace` (the examples use `playground`), then run `node scripts/record-expected.mjs`.

## Self-hosting the compile backend

The backend is in [`backend/`](backend/): a small Node server plus a Dockerfile. It compiles one source file to `wasm32-wasip1` and returns the module. It never runs the compiled program.

Requires Docker on an **x86_64** Linux host (the Dockerfile downloads the Linux x86_64 Blood release).

```sh
git clone https://github.com/port1991/blood-playground
cd blood-playground
docker build -t blood-playground-backend backend
docker run --rm -p 127.0.0.1:8787:8787 \
  --read-only --tmpfs /tmp:rw,nosuid,size=64m --tmpfs /work:rw,nosuid,size=512m \
  --memory 1g --memory-swap 1g --cpus 1 --pids-limit 256 \
  --cap-drop ALL --security-opt no-new-privileges \
  --user 10001:10001 \
  blood-playground-backend
```

Then open the playground, click **Backend**, enter `http://127.0.0.1:8787`, and click **Save**.

Sandbox properties:

- Runs as non-root user `10001`, read-only root filesystem, writable only on the `/tmp` and `/work` tmpfs mounts.
- Memory, CPU and process-count limits come from the `docker run` flags above. Each compile is killed after 30 seconds (`COMPILE_TIMEOUT_MS`), and source is limited to 64 KiB.
- The compiler runs with `--offline`, a clean environment, and one job at a time.
- The container needs its port reachable from your browser, so it is not run with `--network none`. Bind it to `127.0.0.1` as shown so only your machine can reach it. Do not expose it to the internet without your own authentication and rate limiting.
- Cross-origin requests are allowed only from the origins in `ALLOWED_ORIGINS` (default `https://port1991.github.io`, `http://localhost:8000`, `http://127.0.0.1:8000`).

The Dockerfile downloads Blood only from the official `anomalyco/blood` GitHub release and fails if the SHA-256 does not match.

Without Docker, with Blood 0.0.26, Clang and Node installed:

```sh
BLOOD_BIN=/path/to/blood WORK_ROOT=/tmp/blood-pg PORT=8787 ALLOWED_ORIGINS=http://127.0.0.1:8000 node backend/server.mjs
```

API: `GET /health`; `POST /compile` with `{"source": "..."}` returns `{"ok": true, "wasm": "<base64>", "compiler": "blood 0.0.26"}` or `{"ok": false, "diagnostics": "..."}`.

## Limitations

- Edited code runs only with a self-hosted backend (see above).
- One file per run. No packages, dependencies, command-line arguments, standard input, files, network, clock or randomness: the browser host grants only stdout/stderr and exit.
- The program's `main` should use `needs { std.sys.Stdio }`. If the file has no `namespace`, the backend adds `namespace playground`.
- On WebAssembly, Blood traps (division by zero, overflow, out-of-bounds) end with exit code 101 without the `blood trap: ...` message that native builds print.
- A page served over HTTPS cannot call a backend served over plain HTTP on another machine (browsers block mixed content). `http://127.0.0.1` is treated as local by most browsers; otherwise put the backend behind HTTPS.
- Blood is pre-alpha and changes between releases; examples target 0.0.26.

## Other playgrounds

No official Blood playground was found (checked blood-lang.org and the anomalyco GitHub organization). Several community playgrounds exist, for example [build-on-blood/blood-playground](https://github.com/build-on-blood/blood-playground) (precompiled examples) and [tijnjh/bloodwork](https://github.com/tijnjh/bloodwork) (server-side compile). This one adds a verified examples gallery, share links, and a documented self-host backend.

## Local development

```sh
cd site && python3 -m http.server 8000
# open http://127.0.0.1:8000/
```

GitHub Pages currently serves `docs/` from the `main` branch. `.github/workflows/pages.yml` is the Actions-based deploy (it publishes `site/`); it is kept in the repo for when the publishing token has the `workflow` scope.

## License

MIT, Copyright (c) 2026 MadScientist (Zatoshi.dev). See [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
