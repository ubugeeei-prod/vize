import assert from "node:assert/strict";

const [entry, serialized] = process.argv.slice(2);
assert.ok(entry && serialized);
const { requireResultOutputs }: typeof import("../support/composed-report-contract.ts") =
  await import(entry);
requireResultOutputs(JSON.parse(serialized), "source");
