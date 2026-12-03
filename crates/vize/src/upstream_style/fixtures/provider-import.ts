import assert from "node:assert/strict";

const target = process.env.VIZE_UPSTREAM_ENTRY_PROVIDER_URL;
assert(typeof target === "string");
const provider = new URL(target);
assert.equal(provider.protocol, "file:");
await import(provider.href);
process.stdout.write("pure-import");
