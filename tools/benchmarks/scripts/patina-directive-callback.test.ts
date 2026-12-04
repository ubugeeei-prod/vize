import assert from "node:assert/strict";
import test from "node:test";
import { callbackCases, callbackControls, u64 } from "./patina-directive-callback.ts";
const cases = callbackCases();
const packet = () => cases.map((row) => ({ d: row.d, n: row.n, total: row.total, work: row.work, metadata: row.metadata, executions: "1" }));
const stdout = (rows: unknown[]) => rows.map((row) => "CONTROL " + JSON.stringify(row)).join("\n") + "\n";
test("all ten source-pinned callback cases reconcile actual work and getters", () => { assert.equal(callbackControls(stdout(packet())).length, 10); });
test("canonical u64 strings preserve values above JavaScript integer precision", () => { assert.equal(u64("18446744073709551615"), "18446744073709551615"); for (const bad of [1, "01", "-1", "1.0", "18446744073709551616"]) assert.throws(() => u64(bad)); });
test("missing reordered duplicated and false callback packets refuse", () => {
  const original = packet(); assert.throws(() => callbackControls(stdout(original.slice(1)))); assert.throws(() => callbackControls(stdout([...original].reverse()))); assert.throws(() => callbackControls(stdout([...original, original[0]])));
  for (const change of [{ executions: "0" }, { work: ["1", "0", "0", "0"] }, { metadata: [0, 0, 0, 0, 1] }, { total: 1 }, { unexpected: true }]) assert.throws(() => callbackControls(stdout(original.map((row, i) => i === 0 ? { ...row, ...change } : row))));
});
