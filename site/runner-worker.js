// Runs a Blood wasm module off the UI thread so an endless loop can be stopped.
/* global BloodWasi */
importScripts("wasi-host.js");
self.onmessage = async function (ev) {
  try {
    var result = await BloodWasi.run(ev.data);
    self.postMessage({ ok: true, result: result });
  } catch (e) {
    self.postMessage({ ok: false, error: (e && e.message) ? e.message : String(e) });
  }
};
