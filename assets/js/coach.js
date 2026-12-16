/* Lantern speaking coach: browser speech recognition + word-by-word comparison.
   Plain script (no modules, no lookbehind) so old WebViews parse it; also loads in Node for tests.
   window.LanternCoach = { ok, align, score, bestChoice, heardWords, listen } */
(function (root) {
  "use strict";
  var Rec = root.SpeechRecognition || root.webkitSpeechRecognition || null;

  var ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
  var TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  function numberWords(n) {
    if (n < 20) return [ONES[n]];
    if (n < 100) return n % 10 ? [TENS[Math.floor(n / 10)], ONES[n % 10]] : [TENS[n / 10]];
    return null;
  }

  // Lowercase, unify apostrophes, drop punctuation; light British/American spelling folding.
  function norm(w) {
    var s = String(w).toLowerCase().replace(/[‘’`]/g, "'").replace(/[^a-z0-9']/g, "").replace(/^'+|'+$/g, "");
    if (s.length > 4) s = s.replace(/our$/, "or").replace(/ise$/, "ize").replace(/ised$/, "ized").replace(/ising$/, "izing").replace(/tre$/, "ter");
    return s;
  }

  // What the recogniser wrote, as comparable words ("7" -> "seven", "o'clock" kept, "Mr." -> "mr").
  function heardWords(text) {
    var out = [];
    (String(text).match(/[A-Za-z0-9’']+/g) || []).forEach(function (raw) {
      if (/^\d+$/.test(raw)) {
        var nw = numberWords(Number(raw));
        if (nw) { out.push.apply(out, nw); return; }
      }
      var n = norm(raw);
      if (n) out.push(n);
    });
    return out;
  }

  function editDistance(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      for (j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }

  function same(target, heard, name) {
    if (!target || !heard) return false;
    if (target === heard) return true;
    if (target.replace(/'/g, "") === heard.replace(/'/g, "")) return true;
    // Recognisers sometimes drop or add a final -s / -'s; long words tolerate one slip.
    // Names are recognised loosely ("Tess" -> "test"), so capitalised words allow it from four letters.
    if (target.length >= (name ? 4 : 5) && editDistance(target, heard) <= 1) return true;
    return false;
  }

  // target: array of words as shown on screen. Returns [{ word, ok }] using the longest common subsequence,
  // so skipped or extra words do not shift every later word to "wrong".
  function align(target, heardText) {
    var t = target.map(function (w) {
      var parts = /^\d+$/.test(w) ? (numberWords(Number(w)) || [norm(w)]) : [norm(w)];
      return parts;
    });
    var flat = [], owner = [], cap = [];
    t.forEach(function (parts, i) { parts.forEach(function (p) { flat.push(p); owner.push(i); cap.push(i > 0 && /^[A-Z]/.test(target[i])); }); });
    var h = heardWords(heardText);
    var n = flat.length, m = h.length, i, j;
    var dp = [];
    for (i = 0; i <= n; i++) { dp[i] = []; for (j = 0; j <= m; j++) dp[i][j] = 0; }
    for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--)
      dp[i][j] = same(flat[i], h[j], cap[i]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    var hit = flat.map(function () { return false; });
    i = 0; j = 0;
    while (i < n && j < m) {
      if (same(flat[i], h[j], cap[i]) && dp[i][j] === dp[i + 1][j + 1] + 1) { hit[i] = true; i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
      else j++;
    }
    return target.map(function (w, k) {
      var ok = true, any = false;
      for (var x = 0; x < flat.length; x++) if (owner[x] === k) { any = true; ok = ok && hit[x]; }
      // Words with no letters to compare (e.g. a lone dash) count as fine.
      return { word: w, ok: any ? ok : true };
    });
  }

  function score(aligned) {
    if (!aligned.length) return 0;
    return aligned.filter(function (a) { return a.ok; }).length / aligned.length;
  }

  // choices: array of word arrays. alternatives: recogniser transcripts (best first).
  // Returns { index, score, heard } for the best match, index -1 when nothing fits well enough.
  function bestChoice(choices, alternatives) {
    var best = { index: -1, score: 0, heard: alternatives[0] || "" };
    alternatives.forEach(function (alt) {
      var hw = heardWords(alt).length;
      choices.forEach(function (words, i) {
        var s = score(align(words, alt));
        // Penalise a long ramble matching a short choice by chance.
        var extra = Math.max(0, hw - words.length * 1.5) / Math.max(1, words.length);
        s = s - Math.min(0.3, extra * 0.15);
        if (s > best.score + 1e-9) best = { index: i, score: s, heard: alt };
      });
    });
    // Very short choices ("Wait.") need a clear hit; longer ones accept a partial match.
    if (best.index >= 0) {
      var len = choices[best.index].length;
      if (best.score < (len <= 2 ? 0.99 : len <= 4 ? 0.66 : 0.5)) best.index = -1;
    }
    return best;
  }

  // Start one recognition round. opts: { lang, onInterim(text), onResult(alternatives[]), onError(code), onEnd() }.
  // Returns { stop() } or null when the browser has no recognition.
  function listen(opts) {
    if (!Rec) return null;
    var r = new Rec();
    var finals = [], done = false;
    r.lang = opts.lang || "en-US";
    r.interimResults = true;
    r.maxAlternatives = 4;
    r.continuous = false;
    r.onresult = function (ev) {
      var interim = "";
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var res = ev.results[i];
        if (res.isFinal) {
          var alts = [];
          for (var a = 0; a < res.length; a++) if (res[a] && res[a].transcript) alts.push(res[a].transcript.trim());
          finals.push(alts);
        } else interim += res[0].transcript;
      }
      if (interim && opts.onInterim) opts.onInterim(interim);
    };
    r.onerror = function (ev) { if (!done && opts.onError) opts.onError(ev.error || "error"); done = true; };
    r.onend = function () {
      if (!done && finals.length) {
        // Join multiple final segments; keep per-segment alternatives for the first segment.
        var joined = finals.map(function (f) { return f[0]; }).join(" ");
        var alts = [joined].concat(finals.length === 1 ? finals[0].slice(1) : []);
        if (opts.onResult) opts.onResult(alts);
      } else if (!done && opts.onError) opts.onError("no-speech");
      done = true;
      if (opts.onEnd) opts.onEnd();
    };
    try { r.start(); } catch (e) { if (opts.onError) opts.onError("busy"); return null; }
    return { stop: function () { try { r.stop(); } catch (e) { /* already stopped */ } }, abort: function () { done = true; try { r.abort(); } catch (e) { /* ignore */ } if (opts.onEnd) opts.onEnd(); } };
  }

  root.LanternCoach = { ok: !!Rec, align: align, score: score, bestChoice: bestChoice, heardWords: heardWords, listen: listen };
})(typeof window !== "undefined" ? window : globalThis);
