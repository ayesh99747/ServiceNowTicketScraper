import type { ExportFormat } from "./export.ts";
import { SAVED } from "../limits.ts";
import { listOf, propertiesOf, readPolicy } from "../policy/policy.ts";
import { read, write } from "../storage.ts";

export interface Prompt {
  id: string;
  name: string;
  text: string;
  /** Set by the organisation's policy, so it cannot be changed here. */
  managed?: true;
}

export const BUILT_IN: readonly Prompt[] = [
  {
    id: "summary",
    name: "Summary",
    text: `Summarise the record below for someone who has not seen it.

Cover:
- what was reported, and who or what is affected
- what has been done so far
- the current state and the next step

Use only what the record says. If something important is missing or unclear, say so instead of guessing. Keep it under 200 words.`,
  },
  {
    id: "troubleshooting",
    name: "Troubleshooting",
    text: `Help me troubleshoot the issue in the record below.

1. List the symptoms and quote the exact error messages.
2. List what has been tried and what happened.
3. Suggest the most likely causes, most likely first, with the evidence for each.
4. Suggest the next checks, safest first, and what each result would tell us.

Keep facts from the record apart from your own assumptions.`,
  },
  {
    id: "handover",
    name: "Handover",
    text: `Write a handover note for a colleague taking over the record below.

Cover:
- the current state in one or two sentences
- what has been done, and what is still to do
- what the customer has been told or promised, kept apart from internal notes
- risks, deadlines and anyone we are waiting for

Use only what the record says, and point out anything the next person should confirm.`,
  },
];
/** What is wrong with a prompt's text, if anything. It is not cut short, since the end of a long paste would go unnoticed. */
export function textProblem(text: string): string | null {
  const { length } = text.trim();
  if (!length) return "Enter the prompt's text.";
  return length > SAVED.promptLength ? `Shorten the prompt to ${SAVED.promptLength.toLocaleString()} characters. It has ${length.toLocaleString()}.` : null;
}
export const isBuiltIn = (id: string) => BUILT_IN.some((prompt) => prompt.id === id);

export interface OutputSettings {
  format: ExportFormat;
  promptId: string | null;
  /** Shows a summary of the export and asks before it goes to a chat. */
  confirmChat: boolean;
}
const FORMATS: ExportFormat[] = ["markdown", "text", "json", "timeline"];
const OUTPUT_KEY = "output";
/** The user's own prompts, and their versions of the built-in ones under the same id. */
const PROMPTS_KEY = "prompts";

/** Prompts the organisation provides through Chrome's enterprise policy. */
async function loadManaged(): Promise<Prompt[]> {
  const byId = new Map<string, Prompt>();
  for (const raw of listOf(await readPolicy("prompts"))) {
    const { name, text } = propertiesOf(raw);
    if (typeof name !== "string" || typeof text !== "string" || !name.trim() || !text.trim()) continue;
    const title = name.trim().replace(/\s+/g, " ").slice(0, SAVED.nameLength);
    const id = `managed:${title.toLowerCase()}`;
    byId.set(id, { id, name: title, text: text.trim().slice(0, SAVED.promptLength), managed: true });
  }
  return [...byId.values()];
}

/** `saved` holds the user's prompts and the organisation's. */
export async function loadOutput(): Promise<{ settings: OutputSettings; saved: Prompt[] }> {
  const stored = await read<Record<string, unknown>>("local", [OUTPUT_KEY, PROMPTS_KEY]);
  const output = stored[OUTPUT_KEY] as Partial<OutputSettings> | undefined;
  return {
    settings: { format: FORMATS.find((format) => format === output?.format) ?? "markdown", promptId: output?.promptId ?? null, confirmChat: output?.confirmChat === true },
    saved: [...(await loadManaged()), ...((stored[PROMPTS_KEY] as Prompt[] | undefined) ?? [])],
  };
}
export const saveOutput = (settings: OutputSettings) => write("local", { [OUTPUT_KEY]: settings });
export const savePrompts = (saved: Prompt[]) => write("local", { [PROMPTS_KEY]: saved.filter(({ managed }) => !managed) });

/** Built-in prompts, in the user's version if there is one, then the organisation's, then the user's own by name. */
export function allPrompts(saved: Prompt[]): Prompt[] {
  const own = saved.filter(({ id }) => !isBuiltIn(id)).toSorted((a, b) => Number(!!b.managed) - Number(!!a.managed) || a.name.localeCompare(b.name));
  return [...BUILT_IN.map((prompt) => saved.find(({ id }) => id === prompt.id) ?? prompt), ...own];
}
