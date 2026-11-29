import assert from "node:assert/strict";

assert.equal(process.argv.length, 3, "the installed adapter anchor is required");
const anchor = process.argv[2];
assert.ok(anchor, "the installed adapter anchor is required");
assert.equal(new URL(anchor).protocol, "file:", "the adapter anchor must be a file URL");
process.stdout.write(import.meta.resolve("oxlint-plugin-vize/eslint", anchor));
