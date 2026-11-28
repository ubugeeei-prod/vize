import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { authority } from "./authority.ts";
assert(process.env.RELEASE_SHA && process.env.GITHUB_OUTPUT);
const selected = authority(process.env.RELEASE_SHA);
appendFileSync(process.env.GITHUB_OUTPUT, `required=${selected.directory !== undefined}\n`);
appendFileSync(process.env.GITHUB_OUTPUT, `js_packages=${selected.directories.join(" ")}\n`);
