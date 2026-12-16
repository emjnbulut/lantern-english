// Checks interactive stories: schema, graph (reachability, dead ends, endings), stats and dictionary gaps.
// Usage: node tools/gamebook-check.mjs [id ...]   (exit code 1 on errors or missing words)
import { loadAll, Lemma } from "./lib.mjs";
import { loadGamebooks, gamebookStats, gamebookTexts } from "./gamebook-content.mjs";

const { dict, errors: baseErrors } = loadAll();
const { gamebooks, errors, warnings } = loadGamebooks();
const wanted = process.argv.slice(2);
let bad = baseErrors.length + errors.length;
for (const g of gamebooks.filter((x) => !wanted.length || wanted.includes(x.id))) {
  const st = gamebookStats(g);
  console.log(`\n${g.id} (${g.level} ${g.genre}): ${st.nodes} scenes, ${st.words} words, ${st.states} reachable states`);
  for (const [id, e] of Object.entries(st.endings)) console.log(`  ending ${e.kind.padEnd(7)} ${id}: ${e.minChoices}-${e.maxChoices} choices, shortest path ${e.minWords} words`);
  const glossary = Object.fromEntries(Object.entries(g.glossary || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const forms = new Set(gamebookTexts(g).flatMap((t) => t.match(Lemma.WORD_RE) || []));
  const gaps = [...forms].filter((w) => !glossary[Lemma.normalize(w)] && !Lemma.lookup(w, dict));
  console.log(`  dictionary: ${forms.size} forms, ${gaps.length} missing${gaps.length ? " — " + gaps.sort().join(", ") : ""}`);
  bad += gaps.length;
}
if (warnings.length) console.log("\nWARNINGS:\n" + warnings.map((w) => " - " + w).join("\n"));
if (baseErrors.length || errors.length) console.log("\nERRORS:\n" + [...baseErrors, ...errors].map((e) => " - " + e).join("\n"));
console.log(bad ? "\nNOT OK" : "\nOK");
process.exitCode = bad ? 1 : 0;
