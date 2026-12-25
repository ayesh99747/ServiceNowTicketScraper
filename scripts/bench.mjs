/** Times the slowest work the extension does, on made-up records. `npm run bench`, or with the root of another copy to compare. */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(process.argv[2] ?? ".");
const load = (path) => import(pathToFileURL(resolve(root, "src", path)).href);
const { buildHistory, keepEntries } = await load("content/adapters/workspace/history.ts");
const { defaultRedaction, redactRecord, Search } = await load("shared/privacy/redact.ts");
const { findingsIn } = await load("shared/privacy/findings.ts");
const { buildExport } = await load("shared/export/export.ts");
const { renderMarkdown } = await load("shared/export/markdown.ts");
const { defaultPreferences } = await load("shared/preferences.ts");

/** The middle of several runs, after one to warm up. */
function time(name, work, runs = 5) {
  work();
  const took = Array.from({ length: runs }, () => {
    const start = performance.now();
    work();
    return performance.now() - start;
  }).toSorted((a, b) => a - b);
  console.log(`${name.padEnd(52)} ${took[runs >> 1].toFixed(1).padStart(8)} ms`);
}

const stamp = (minutes) => new Date(Date.UTC(2026, 0, 1) + minutes * 60_000).toISOString().slice(0, 19).replace("T", " ");
const entry = (i, text, timestamp = stamp(i)) => ({ kind: "comment", label: "Comments", author: `Person ${i % 20}`, timestamp, text, changes: [] });
const history = (entries) => buildHistory(entries.toReversed(), { stated: 0, listed: entries.length, unloaded: 0, windowed: true }, false, "");

for (const count of [100, 250, 500, 1000]) {
  const all = Array.from({ length: count }, (_, i) => entry(i, `Entry ${i}`));
  const [before, now] = [history(all), history(all.slice(count / 2))];
  time(`merge ${count} entries, half still on the page`, () => keepEntries(now, before, ""));
}
{
  // A bulk import: one author and time, and nothing in common, so no search ends early.
  const same = (prefix) => history(Array.from({ length: 1000 }, (_, i) => ({ ...entry(0, `${prefix} ${i}`), author: "System" })));
  const [before, now] = [same("before"), same("now")];
  time("merge 1000 against 1000 others of the same minute", () => keepEntries(now, before, ""));
}

const words = "The user reports that the application stops responding after signing in and the page never finishes loading. ";
const mail = (i) => `From: person${i % 60}@example.com\nTo: desk@example.com\nPhone: +44 20 7946 ${String(1000 + i)}\n\n${words.repeat(12)}\nhttps://wiki.corp/page/${i}\n> ${words.repeat(12)}`;
const log = (lines, from) => Array.from({ length: lines }, (_, i) => `${stamp(from + i)}.123 INFO [worker-${i % 8}] com.example.Handler request=${from + i} from 10.0.${(from + i) % 250}.${i % 250} to https://app${i % 40}.internal/api/v1/item?id=${i} took ${i % 900} ms`).join("\n");
const record = (texts) => ({
  adapterId: "bench", table: "incident", tableLabel: "Incident", displayValue: "INC1", url: "https://dev1.example.com/incident.do", warnings: [],
  fields: [{ name: "number", label: "Number", section: "Main", value: "INC1" }, { name: "caller_id", label: "Caller", section: "Main", value: "Abel Tuter" }],
  activity: { present: true, loading: false, unread: 0, warnings: [], entries: texts.map((text, i) => entry(i, text)) },
});
const settings = { ...defaultRedaction(), enabled: true, patterns: ["EMP-####", "CUST@@###"], domains: ["corp.example.com", "acme.net"] };
const cases = {
  "20 short comments": record(Array.from({ length: 20 }, (_, i) => `Called person${i}@example.com. ${words}`)),
  "1000 short comments": record(Array.from({ length: 1000 }, (_, i) => `Update ${i}: ${words}`)),
  "300 emails": record(Array.from({ length: 300 }, (_, i) => mail(i))),
  "10 logs of 500 lines": record(Array.from({ length: 10 }, (_, i) => log(500, i * 500))),
};
for (const [name, of] of Object.entries(cases)) {
  const redact = () => redactRecord(of, settings, new Set(["caller_id"]), new Set());
  const { record: safe, findings } = redact();
  const doc = buildExport(safe, defaultPreferences(), { now: new Date(0), boundary: "x", redacted: 0 });
  const text = renderMarkdown(doc);
  console.log(`\n${name}: ${Math.round(text.length / 1000)} kB, ${findings.length} values`);
  let run = 0;
  // Other settings each time, so that nothing found before can be used again.
  time("  redact, first time", () => redactRecord(of, { ...settings, patterns: [...settings.patterns, `X${run++}-##`] }, new Set(["caller_id"]), new Set()));
  const search = Search && new Search();
  time("  redact, again with the same settings", () => redactRecord(of, settings, new Set(["caller_id"]), new Set(), search));
  time("  write Markdown", () => renderMarkdown(buildExport(safe, defaultPreferences(), { now: new Date(0), boundary: "x", redacted: 0 })));
  time("  count placeholders", () => findingsIn(text, doc, findings));
}
