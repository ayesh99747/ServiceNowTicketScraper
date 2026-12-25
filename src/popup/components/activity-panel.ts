import { isAutomated, type Narrowing, type Selection } from "../../shared/activity/activity-filter.ts";
import { type ActivityFilter, includesActivity, isWithheldByPrivacy, LIMITS, PERIODS, type TablePreferences } from "../../shared/preferences.ts";
import type { ActivityEntry, ActivityHistory, ActivityKind } from "../../shared/types.ts";
import { $, choice, element } from "../dom.ts";

const NAMES: Record<ActivityKind, string> = {
  comment: "Comments (customer-facing)",
  work_note: "Work notes (internal)",
  field_change: "Field changes",
  email: "Emails",
  other: "Other activity",
};
const PERIOD_NAMES: Record<ActivityFilter["since"], string> = {
  all: "All dates",
  "1d": "Last 24 hours",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  reassigned: "Since last reassignment",
  customer: "Since last customer response",
};

export interface ActivityState {
  activity: ActivityHistory;
  /** The same entries as they may be shown, so with placeholders while redaction is on. */
  shown: ActivityEntry[];
  prefs: TablePreferences;
  narrowing: Narrowing;
  selection: Selection;
}
export interface ActivityActions {
  includeKind(kind: ActivityKind, on: boolean): void;
  filter(change: Partial<ActivityFilter>): void;
  narrow(change: Partial<Narrowing>): void;
}

let state: ActivityState | null = null;
let actions: ActivityActions;
let listed = "";
const picker = () => $<HTMLDetailsElement>("activity-picker");

const FLAGS = { "hide-automated": "hideAutomated", "hide-repeats": "hideRepeats", "only-with-files": "onlyWithFiles" } as const;

export function setUpActivity(given: ActivityActions): void {
  actions = given;
  const since = $<HTMLSelectElement>("activity-since");
  const limit = $<HTMLSelectElement>("activity-limit");
  const author = $<HTMLSelectElement>("activity-author");
  since.append(...PERIODS.map((period) => new Option(PERIOD_NAMES[period], period)));
  limit.append(...LIMITS.map((count) => new Option(count ? `Latest ${count}` : "No limit", String(count))));
  since.addEventListener("change", () => actions.filter({ since: since.value as ActivityFilter["since"] }));
  limit.addEventListener("change", () => actions.filter({ limit: Number(limit.value) }));
  // By position, since an entry can lack an author and names are free text.
  author.addEventListener("change", () => actions.narrow({ author: author.selectedOptions[0]?.dataset.author ?? null }));
  const keywords = $<HTMLInputElement>("activity-keywords");
  keywords.addEventListener("input", () => actions.narrow({ keywords: keywords.value }));
  for (const [id, flag] of Object.entries(FLAGS)) {
    $(id).addEventListener("change", (event) => actions.filter({ [flag]: (event.target as HTMLInputElement).checked }));
  }
  picker().addEventListener("toggle", showEntries);
  $("activity-unpick").addEventListener("click", () => {
    actions.narrow({ picks: new Map() });
    picker().querySelector("summary")!.focus(); // The button is gone.
  });
}

function showKinds({ activity, prefs }: ActivityState): void {
  const kinds = (Object.keys(NAMES) as ActivityKind[])
    .map((kind) => ({ kind, count: activity.entries.filter((entry) => entry.kind === kind).length }))
    .filter(({ kind, count }) => count || kind === "comment" || kind === "work_note");
  const group = $("activity-kinds");
  const focused = document.activeElement?.closest<HTMLElement>("[data-kind]")?.dataset.kind;
  group.replaceChildren(
    ...kinds.map(({ kind, count }) => {
      const withheld = isWithheldByPrivacy(prefs, kind);
      const row = choice(`${NAMES[kind]}: ${count}${withheld ? " (left out by privacy mode)" : ""}`, includesActivity(prefs, kind), (on) => actions.includeKind(kind, on));
      row.querySelector("input")!.disabled = withheld;
      row.dataset.kind = kind;
      return row;
    }),
  );
  if (focused) group.querySelector<HTMLElement>(`[data-kind="${focused}"] input`)?.focus();
}

function showAuthors({ activity, shown, narrowing, selection }: ActivityState): void {
  const select = $<HTMLSelectElement>("activity-author");
  const names = new Set(selection.candidates.map((i) => activity.entries[i]!.author));
  if (narrowing.author !== null) names.add(narrowing.author);
  const nameOf = (author: string) => shown[activity.entries.findIndex((entry) => entry.author === author)]?.author || (author && "Author not listed") || "Unknown author";
  const sorted = [...names].toSorted((a, b) => a.localeCompare(b));
  // Replacing the options would close a list the user has open.
  const isSame = select.options.length === sorted.length + 1 && sorted.every((name, i) => select.options[i + 1]!.dataset.author === name && select.options[i + 1]!.text === nameOf(name));
  if (!isSame) {
    const options = sorted.map((name) => {
      const option = new Option(nameOf(name));
      option.dataset.author = name;
      return option;
    });
    select.replaceChildren(new Option("All authors"), ...options);
  }
  select.selectedIndex = narrowing.author === null ? 0 : sorted.indexOf(narrowing.author) + 1;
}

const describe = ({ text, changes, label }: ActivityEntry) =>
  (text || changes.map(({ field, change }) => `${field}: ${change}`).join(", ") || label).replace(/\s+/g, " ").slice(0, 160);

function entryRow(entry: ActivityEntry, shown: ActivityEntry, position: number): HTMLElement {
  const row = choice([entry.timestamp || "Unknown time", shown.author || "Unknown author"].join(", "), false, (on) =>
    actions.narrow({ picks: new Map(state!.narrowing.picks).set(entry.key!, on) }),
  );
  row.dataset.entry = String(position);
  row.append(element("span", describe(shown), "value"));
  return row;
}

/** Newest first, so what the limit keeps is at the top. Built only while open, since there can be hundreds. */
function showEntries(): void {
  if (!state || !picker().open) return;
  const { activity, shown, selection } = state;
  const list = $("activity-entries");
  const positions = selection.candidates.toReversed();
  const key = JSON.stringify(positions.map((i) => [i, activity.entries[i]!.key, shown[i]!.author, describe(shown[i]!)]));
  if (key !== listed) {
    const focused = document.activeElement?.closest<HTMLElement>("[data-entry]")?.dataset.entry;
    list.replaceChildren(...positions.map((i) => entryRow(activity.entries[i]!, shown[i]!, i)));
    if (focused) list.querySelector<HTMLElement>(`[data-entry="${focused}"] input`)?.focus();
    listed = key;
  }
  for (const row of list.querySelectorAll<HTMLElement>("[data-entry]")) row.querySelector("input")!.checked = selection.chosen.has(Number(row.dataset.entry));
}

export function clearActivity(): void {
  state = null;
  listed = "";
  $("activity-entries").replaceChildren();
  $("activity-author").replaceChildren();
  $<HTMLInputElement>("activity-keywords").value = "";
}

export function renderActivity(next: ActivityState): void {
  state = next;
  const { activity, prefs, narrowing, selection } = next;
  const filter = prefs.activityFilter;
  $("activity").hidden = !activity.present;
  if (!activity.present) return;
  showKinds(next);
  $("activity-filters").hidden = !activity.entries.length;
  $<HTMLSelectElement>("activity-since").value = filter.since;
  $<HTMLSelectElement>("activity-limit").value = String(filter.limit);
  showAuthors(next);
  const keywords = $<HTMLInputElement>("activity-keywords");
  if (keywords.value !== narrowing.keywords) keywords.value = narrowing.keywords;
  for (const [id, flag] of Object.entries(FLAGS)) $<HTMLInputElement>(id).checked = filter[flag];

  // Counted even when they leave nothing out, since the filters themselves are out of sight.
  const active = [filter.since !== "all", filter.limit, narrowing.author !== null, narrowing.keywords.trim(), ...Object.values(FLAGS).map((flag) => filter[flag])].filter(Boolean).length;
  $("activity-narrow-label").textContent = active ? `Filter activity (${active} active)` : "Filter activity";

  const candidates = selection.candidates.map((i) => activity.entries[i]!);
  $("hide-automated-label").textContent = `Exclude automated entries: ${candidates.filter(isAutomated).length}`;
  $("only-with-files-label").textContent = `Only entries with attachments: ${candidates.filter(({ files }) => files).length}`;
  $("activity-summary").textContent = `${selection.chosen.size} of ${activity.entries.length} ${activity.entries.length === 1 ? "entry" : "entries"} selected`;
  const notes = $("activity-notes");
  notes.hidden = !selection.notes.length;
  if (notes.textContent !== selection.notes.join(" ")) notes.textContent = selection.notes.join(" ");
  $("activity-unpick").hidden = !narrowing.picks.size;
  showEntries();
}
