import assert from "node:assert/strict";
import { appendFileSync, readFileSync } from "node:fs";
const manifest = JSON.parse(readFileSync("npm/native/package.json", "utf8")) as { version: string };
assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
assert(process.env.GITHUB_OUTPUT);
appendFileSync(process.env.GITHUB_OUTPUT, `version=${manifest.version}\n`);
