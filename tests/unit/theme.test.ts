import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync("src/popup/popup.css", "utf8");
const colours = Object.fromEntries([...css.matchAll(/^ {2}--([a-z-]+): (?:light-dark\((#\w{6}), (#\w{6})\)|(#\w{6}));$/gm)].map(([, name, light, dark, both]) => [name, { light: light ?? both!, dark: dark ?? both! }]));

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [darker, lighter] = [luminance(a), luminance(b)].toSorted((x, y) => x - y);
  return (lighter! + 0.05) / (darker! + 0.05);
}

test("text can be read in light and dark", () => {
  const pairs = [
    ...["text", "muted", "accent", "warn-text", "bad-text"].flatMap((text) => ["bg", "panel"].map((on) => [text, on])),
    ["warn-text", "warn-bg"], ["bad-text", "bad-bg"], ["on-button", "button"],
  ];
  for (const theme of ["light", "dark"] as const) {
    for (const [text, on] of pairs) {
      const found = contrast(colours[text!]![theme], colours[on!]![theme]);
      // What the accessibility guidelines ask of text this small.
      assert.ok(found >= 4.5, `${text} on ${on}, ${theme}: ${found.toFixed(2)}`);
    }
  }
});
test("fields, buttons and the focus can be told from what is around them", () => {
  for (const theme of ["light", "dark"] as const) {
    for (const edge of ["control", "accent"]) for (const on of ["bg", "panel"]) {
      const found = contrast(colours[edge]![theme], colours[on]![theme]);
      assert.ok(found >= 3, `${edge} on ${on}, ${theme}: ${found.toFixed(2)}`);
    }
  }
});
test("every colour is one of the theme's, so that none stays behind when it changes", () => {
  const rules = css.slice(css.indexOf("* { box-sizing"));
  assert.deepEqual(rules.match(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b(?=[;, )])/gi) ?? [], []);
  for (const [, name] of rules.matchAll(/var\(--([a-z-]+)\)/g)) assert.ok(colours[name!], name);
});
