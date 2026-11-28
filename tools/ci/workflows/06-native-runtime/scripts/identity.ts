import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { source } from "./common.ts";
assert(process.env.GITHUB_OUTPUT);
appendFileSync(process.env.GITHUB_OUTPUT, `source=${source()}\n`);
