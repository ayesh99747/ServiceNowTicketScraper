import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesSearch, selectPopulated } from "../../src/shared/field-tools.ts";
import { defaultPreferences, isSelected, setAllSelected } from "../../src/shared/preferences.ts";

const field = (name: string, value = "", unread = false) => ({ name, label: name, section: "Main", value, ...(unread && { unread }) });

test("searches labels, technical names and sections, in any order, case or accent", () => {
  const resume = { name: "u_close_notes", label: "Résumé", section: "Closure Information", value: "secret" };
  for (const query of ["", "resume", "RÉSUMÉ", "u_close", "closure", "notes  closure"]) assert.ok(matchesSearch(resume, query), query);
  for (const query of ["secret", "resume caller"]) assert.ok(!matchesSearch(resume, query), query);
});

test("selects populated fields, deselects empty ones and leaves unloaded ones alone", () => {
  const fields = [field("full", "x"), field("empty"), field("unloaded", "", true)];
  const chosen = (all: boolean) => {
    const prefs = selectPopulated(setAllSelected(defaultPreferences(), all), fields);
    return fields.filter(({ name }) => isSelected(prefs, name)).map(({ name }) => name);
  };
  assert.deepEqual(chosen(true), ["full", "unloaded"]);
  assert.deepEqual(chosen(false), ["full"]);
});
