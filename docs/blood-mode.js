// CodeMirror 5 mode for the Blood language.
// Keyword lists follow the official TextMate grammar (anomalyco/blood-textmate, MIT).
(function (mod) {
  if (typeof exports === "object" && typeof module === "object") mod(require("../../lib/codemirror"));
  else if (typeof define === "function" && define.amd) define(["../../lib/codemirror"], mod);
  else mod(CodeMirror);
})(function (CodeMirror) {
  "use strict";
  var defs = /\b(fn|struct|enum|trait|impl|service|layer|bundle|type|test|prop|namespace)\b/;
  var modifiers = /\b(pub|priv|mut|move|view|linear|shareable|extern|default|dyn)\b/;
  var control = /\b(if|else|match|loop|while|for|in|continue|return|break|try|catch|defer|errdefer|provide|scope|with_timeout|fork|all|race_ok|race)\b/;
  var keywords = /\b(let|const|requires|ensures|needs|fails|where|from|is|assert|fail|quote)\b/;
  var atoms = /\b(true|false)\b/;
  var selfs = /\b(self|Self)\b/;
  var primitives = /\b(bool|str|u8|u16|u32|u64|i8|i16|i32|i64|f16|f32|f64|simd|buf)\b/;
  var number = /\b(?:0[xX][0-9a-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|[0-9][0-9_]*(?:\.[0-9][0-9_]*)?(?:[eE][+-]?[0-9]+)?)(?:u8|u16|u32|u64|i8|i16|i32|i64|f32|f64)?\b/;

  CodeMirror.defineMode("blood", function () {
    function inString(stream, state) {
      while (!stream.eol()) {
        if (stream.match(/^\$\$/)) continue;
        if (stream.match(/^\\\$/)) continue;
        if (stream.match(/^\\./)) continue;
        if (stream.match(/^\$\{/)) { state.interp = 1; state.inStr = true; return "variable-2"; }
        if (stream.match(/^\$[A-Za-z_][A-Za-z0-9_]*/)) return "variable-2";
        if (stream.next() === '"') { state.inStr = false; return "string"; }
      }
      return "string";
    }
    return {
      startState: function () { return { inStr: false, interp: 0, raw: false }; },
      token: function (stream, state) {
        if (state.inStr && state.interp === 0) return inString(stream, state);
        if (stream.eatSpace()) return null;
        if (state.interp > 0) {
          if (stream.peek() === "{") { stream.next(); state.interp++; return null; }
          if (stream.peek() === "}") {
            stream.next(); state.interp--;
            if (state.interp === 0) { state.inStr = true; return "variable-2"; }
            return null;
          }
        }
        if (stream.match("//")) { stream.skipToEnd(); return "comment"; }
        if (stream.match(/^r#*"/)) { state.inStr = true; return "string"; }
        if (stream.peek() === '"') { stream.next(); state.inStr = true; return inString(stream, state); }
        if (stream.match(/^b?"/)) { state.inStr = true; return inString(stream, state); }
        if (stream.match(/^'(?:\\(?:["'\\nrt0]|x[0-9a-fA-F]{2}|u\{\+?[0-9a-fA-F]+\})|[^\\'\n\r])'/)) return "string";
        if (stream.match(number)) return "number";
        if (stream.match(/^\.[A-Z][A-Za-z0-9_]*/)) return "variable-3";
        if (stream.match(/^@[A-Za-z_][A-Za-z0-9_.]*/)) return "meta";
        if (stream.match(defs)) return "def";
        if (stream.match(modifiers)) return "modifier";
        if (stream.match(control)) return "control";
        if (stream.match(keywords)) return "keyword";
        if (stream.match(atoms)) return "atom";
        if (stream.match(selfs)) return "builtin";
        if (stream.match(primitives)) return "type";
        if (stream.match(/^[A-Z][A-Za-z0-9_]*/)) return "type";
        if (stream.match(/^[a-z_][A-Za-z0-9_]*(?=\s*\()/)) return "callee";
        if (stream.match(/^[a-z_][A-Za-z0-9_]*/)) return "variable";
        if (stream.match(/^(?:->|=>|==|!=|<=|>=|<<|>>|&&|\|\||\?\?|\.\.=|\.\.|[-+*\/%&|^!~=<>.?])/)) return "operator";
        stream.next();
        return null;
      },
      languageData: { commentTokens: { line: "//" } }
    };
  });
  CodeMirror.defineMIME("text/x-blood", "blood");
});
