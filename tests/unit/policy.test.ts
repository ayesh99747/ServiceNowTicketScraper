import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { allPrompts, loadOutput, savePrompts } from "../../src/shared/export/prompts.ts";
import { loadAiPolicy } from "../../src/shared/policy/ai-policy.ts";
import { currentRules, loadRedaction, withPolicy } from "../../src/shared/privacy/redact.ts";

const original = globalThis.chrome;
afterEach(() => void (globalThis.chrome = original));
function stub(policy: Record<string, unknown> | null, local: Record<string, unknown> = {}) {
  const managed = { get: async () => (policy ? policy : Promise.reject(new Error('"managed" is not available in this instance of Chrome'))) };
  globalThis.chrome = { storage: { managed, local: { get: async () => local, set: async (items: object) => void Object.assign(local, items) } } } as unknown as typeof chrome;
  return local;
}
const redaction = { enabled: true, patterns: ["EMP-####", "x"], domains: ["https://Corp.Example/"], sensitiveFields: [{ table: "Incident", fields: ["caller_id", 3] }, { table: "problem", fields: ["other"] }, null] };

test("adds the organisation's redaction to the user's, for this table only", async () => {
  stub({ redaction }, { redaction: { patterns: ["C-##"], domains: [] } });
  const { settings, sensitiveFields, policy } = await loadRedaction({ table: "incident" });
  assert.deepEqual([...policy.sensitiveFields], ["caller_id"]);
  assert.deepEqual([settings.patterns, [...sensitiveFields]], [["C-##"], []]);
  const both = withPolicy(settings, policy);
  assert.deepEqual([both.patterns, both.domains], [["EMP-####", "C-##"], ["corp.example"]]);
});
test("starts redaction as the organisation says, until the user decides", async () => {
  stub({ redaction });
  assert.equal((await loadRedaction({ table: "incident" })).settings.enabled, true);
  stub({ redaction }, { redaction: { enabled: false } });
  assert.equal((await loadRedaction({ table: "incident" })).settings.enabled, false);
  stub(null);
  assert.equal((await loadRedaction({ table: "incident" })).settings.enabled, false);
});
test("copes with a policy of the wrong shape", async () => {
  for (const wrong of [null, "x", 1, [], { patterns: "x", domains: [1], sensitiveFields: {} }]) {
    stub({ redaction: wrong, prompts: wrong });
    const { policy } = await loadRedaction({ table: "incident" });
    assert.deepEqual([policy.patterns, policy.domains, policy.sensitiveFields.size], [[], [], 0]);
    assert.deepEqual((await loadOutput()).saved, []);
  }
});
test("offers the organisation's prompts, and never saves them as the user's", async () => {
  const own = { id: "1", name: "Mine", text: "x" };
  const local = stub({ prompts: [{ name: "RCA", text: "Find the cause" }, { name: "No text" }] }, { prompts: [own] });
  const { saved } = await loadOutput();
  assert.deepEqual(allPrompts(saved).slice(-2).map(({ name, managed }) => [name, managed]), [["RCA", true], ["Mine", undefined]]);
  await savePrompts(saved);
  assert.deepEqual(local["prompts"], [own]);
});
test("takes only Chrome's own word for it that there are no policies", async () => {
  stub(null);
  assert.equal((await loadAiPolicy()).chats.length, 4);
  for (const message of ["The storage service is not available", "Managed storage is temporarily not available in this instance of Chrome", "Operation not supported"]) {
    globalThis.chrome = { storage: { managed: { get: async () => Promise.reject(new Error(message)) } } } as unknown as typeof chrome;
    await assert.rejects(loadAiPolicy(), /could not be read/, message);
  }
});
test("knows which policy it redacts under", async () => {
  stub({ redaction });
  const { policy } = await loadRedaction({ table: "incident" });
  assert.equal(policy.rules, await currentRules());
  stub({ redaction: { ...redaction, enforced: true } });
  assert.notEqual(policy.rules, await currentRules());
  stub({});
  assert.equal((await loadRedaction({ table: "incident" })).policy.rules, await currentRules());
});
