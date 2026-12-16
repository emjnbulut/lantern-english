// Interactive "Sen Seç" stories (type "gamebook"): a graph of short scenes joined by English choices.
// Separate collection: bundled as window.LANTERN_GAMEBOOKS in data/gamebooks.js; never in library/bookmarks.
import fs from "node:fs";
import path from "node:path";
import { ROOT, LEVELS, GENRES, Lemma } from "./lib.mjs";

export const ENDING_KINDS = ["best", "good", "bad", "strange"];
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const object = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v) => typeof v === "string" && !!v.trim() && !/<[^>]*>|_[A-Za-z][^_]*_/.test(v);
const list = (v) => v === undefined ? [] : Array.isArray(v) ? v : [v];
const words = (paragraphs) => (paragraphs || []).join(" ").match(Lemma.WORD_RE)?.length ?? 0;

// Limits per level: [min total words, max total words, min endings, min words on the shortest winning path]
const LIMITS = { A1: [1500, 3500, 4], A2: [2200, 4500, 4], B1: [3500, 6500, 5], B2: [4500, 8000, 5], C1: [5000, 9000, 5], C2: [5000, 9000, 5] };

const visible = (choice, flags) => list(choice.requires).every((f) => flags.has(f)) && !list(choice.unless).some((f) => flags.has(f));

// Explore every (scene, flags) state the reader can actually reach.
export function explore(g) {
  const key = (node, flags) => node + "|" + [...flags].sort().join(",");
  const start = { node: g.start, flags: new Set(), depth: 0, words: words(g.nodes[g.start]?.paragraphs) };
  const states = new Map([[key(start.node, start.flags), start]]);
  const edges = new Map(); // stateKey -> [stateKey]
  const queue = [start];
  while (queue.length) {
    const s = queue.shift();
    const k = key(s.node, s.flags);
    const node = g.nodes[s.node];
    const out = [];
    for (const c of node && Array.isArray(node.choices) ? node.choices : []) {
      if (!visible(c, s.flags) || !g.nodes[c.to]) continue;
      const flags = new Set(s.flags);
      list(c.set).forEach((f) => flags.add(f));
      const nk = key(c.to, flags);
      out.push(nk);
      if (!states.has(nk)) {
        const n = { node: c.to, flags, depth: s.depth + 1, words: s.words + words(g.nodes[c.to].paragraphs) };
        states.set(nk, n); queue.push(n);
      }
    }
    edges.set(k, out);
  }
  return { states, edges };
}

export function validateGamebook(d, file, errors, warnings = []) {
  const e = (m) => errors.push(`${file}: ${m}`);
  const w = (m) => warnings.push(`${file}: ${m}`);
  if (!object(d)) { e("gamebook must be an object"); return; }
  if (typeof d.id !== "string" || !KEBAB.test(d.id)) e("id must be kebab-case");
  if (path.basename(file, ".json") !== d.id) e(`file name must equal id (${d.id})`);
  if (d.type !== "gamebook") e('type must be "gamebook"');
  for (const k of ["title", "summaryTr", "roleTr"]) if (!text(d[k])) e(`missing ${k}`);
  if (d.author !== "Lantern Original") e('author must be "Lantern Original"');
  if (!LEVELS.includes(d.level)) e(`level must be one of ${LEVELS}`);
  if (!GENRES.includes(d.genre)) e(`genre must be one of ${GENRES}`);
  if (d.glossary !== undefined && !object(d.glossary)) e("glossary must be an object");
  if (!Array.isArray(d.phrases) || d.phrases.length < 4) e("phrases: need >= 4");
  else d.phrases.forEach((p, i) => { if (!object(p) || !text(p.en) || !text(p.tr)) e(`phrase ${i} needs en+tr`); });
  if (!object(d.nodes)) { e("nodes must be an object"); return; }
  if (!d.nodes[d.start]) e("start must name a node");
  const setFlags = new Set(), usedFlags = new Set();
  let endings = 0, total = 0;
  for (const [id, n] of Object.entries(d.nodes)) {
    const ne = (m) => e(`node "${id}": ${m}`);
    if (!KEBAB.test(id)) ne("id must be kebab-case");
    if (!object(n)) { ne("must be an object"); continue; }
    if (!Array.isArray(n.paragraphs) || !n.paragraphs.length) { ne("needs paragraphs"); continue; }
    n.paragraphs.forEach((p, i) => { if (!text(p) || p.startsWith("## ")) ne(`paragraph ${i} must be plain text (no headings/markup)`); });
    const count = words(n.paragraphs);
    total += count;
    if (count < 35) ne(`too short (${count} words, min 35)`);
    if (count > 320) ne(`too long (${count} words, max 320)`);
    if (n.ending !== undefined) {
      endings++;
      if (n.choices !== undefined) ne("an ending has no choices");
      if (!object(n.ending) || !ENDING_KINDS.includes(n.ending.kind) || !text(n.ending.titleTr) || !text(n.ending.noteTr)) ne(`ending needs kind (${ENDING_KINDS}), titleTr and noteTr`);
      continue;
    }
    if (!Array.isArray(n.choices) || n.choices.length < 1 || n.choices.length > 4) { ne("needs 1-4 choices (or an ending)"); continue; }
    const targets = new Set();
    n.choices.forEach((c, i) => {
      const ce = (m) => ne(`choice ${i}: ${m}`);
      if (!object(c)) { ce("must be an object"); return; }
      if (!text(c.text)) ce("needs English text");
      else if (words([c.text]) > 22) ce("text too long (max 22 words; the reader may say it aloud)");
      if (!d.nodes[c.to]) ce(`unknown target "${c.to}"`);
      if (c.to === id) ce("points to itself");
      for (const k of ["set", "requires", "unless"]) list(c[k]).forEach((f) => { if (typeof f !== "string" || !KEBAB.test(f)) ce(`${k} flags must be kebab-case strings`); });
      list(c.set).forEach((f) => setFlags.add(f));
      list(c.requires).concat(list(c.unless)).forEach((f) => usedFlags.add(f));
      const t = [c.to, list(c.set).join(), list(c.requires).join(), list(c.unless).join()].join("|");
      if (targets.has(t)) ce("duplicates another choice's target and conditions");
      targets.add(t);
    });
  }
  for (const f of usedFlags) if (!setFlags.has(f)) e(`flag "${f}" is checked but never set`);
  for (const f of setFlags) if (!usedFlags.has(f)) w(`flag "${f}" is set but never checked`);
  const lim = LIMITS[d.level];
  if (lim) {
    if (total < lim[0] || total > lim[1]) e(`total words ${total} outside ${lim[0]}-${lim[1]} for ${d.level}`);
    if (endings < lim[2]) e(`needs >= ${lim[2]} endings (has ${endings})`);
  }
  if (errors.some((m) => m.startsWith(file + ":"))) return;

  // Graph checks on reachable states.
  const { states, edges } = explore(d);
  const reachedNodes = new Set([...states.values()].map((s) => s.node));
  for (const id of Object.keys(d.nodes)) if (!reachedNodes.has(id)) e(`node "${id}" is unreachable`);
  const endingKinds = new Set();
  for (const [k, s] of states) {
    const n = d.nodes[s.node];
    if (n.ending) { endingKinds.add(n.ending.kind); continue; }
    if (!edges.get(k).length) e(`node "${s.node}" has no visible choice with flags [${[...s.flags]}] (dead end)`);
  }
  if (!endingKinds.has("best")) e('needs at least one "best" ending');
  if (!endingKinds.has("bad")) e('needs at least one "bad" ending');
  // Every reachable state must still be able to reach some ending (no endless loops).
  const canEnd = new Set([...states].filter(([, s]) => d.nodes[s.node].ending).map(([k]) => k));
  let grew = true;
  while (grew) {
    grew = false;
    for (const [k, out] of edges) if (!canEnd.has(k) && out.some((o) => canEnd.has(o))) { canEnd.add(k); grew = true; }
  }
  for (const [k, s] of states) if (!canEnd.has(k)) { e(`from node "${s.node}" with flags [${[...s.flags]}] no ending can be reached`); break; }
  const best = [...states.values()].filter((s) => d.nodes[s.node].ending?.kind === "best");
  const shortestBest = Math.min(...best.map((s) => s.depth));
  if (shortestBest < 6) e(`a "best" ending is reachable after only ${shortestBest} choices (min 6)`);
  const single = [...states].filter(([k, s]) => !d.nodes[s.node].ending && edges.get(k).length === 1).length;
  const open = [...states].filter(([, s]) => !d.nodes[s.node].ending).length;
  if (single > open * 0.35) w(`${single}/${open} reachable scenes offer only one choice; prefer real decisions`);
}

export function gamebookStats(d) {
  const { states } = explore(d);
  const ends = [...states.values()].filter((s) => d.nodes[s.node].ending);
  const byEnding = {};
  for (const s of ends) {
    const b = byEnding[s.node] || (byEnding[s.node] = { kind: d.nodes[s.node].ending.kind, minChoices: Infinity, maxChoices: 0, minWords: Infinity });
    b.minChoices = Math.min(b.minChoices, s.depth); b.maxChoices = Math.max(b.maxChoices, s.depth); b.minWords = Math.min(b.minWords, s.words);
  }
  return {
    nodes: Object.keys(d.nodes).length,
    words: Object.values(d.nodes).reduce((n, x) => n + words(x.paragraphs), 0),
    states: states.size,
    endings: byEnding,
  };
}

export function loadGamebooks(root = ROOT) {
  const dir = path.join(root, "content/gamebooks");
  const gamebooks = [], errors = [], warnings = [], ids = new Set();
  if (!fs.existsSync(dir)) return { gamebooks, errors, warnings };
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const file = path.join("content/gamebooks", name).replace(/\\/g, "/");
    let data;
    try { data = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8").replace(/^﻿/, "")); }
    catch (err) { errors.push(`${file}: invalid JSON: ${err.message}`); continue; }
    validateGamebook(data, file, errors, warnings);
    if (!object(data)) continue;
    if (ids.has(data.id)) errors.push(`${file}: duplicate gamebook id ${data.id}`);
    ids.add(data.id);
    gamebooks.push(data);
  }
  return { gamebooks, errors, warnings };
}

// Every English string the reader can hover in a gamebook: scenes + choices.
export function gamebookTexts(d) {
  const out = [];
  for (const n of Object.values(d.nodes || {})) {
    out.push(...(n.paragraphs || []));
    for (const c of n.choices || []) if (c && c.text) out.push(c.text);
  }
  return out;
}
