import assert from "node:assert/strict";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { nodeVersion } from "./literal-style-pins.ts";
import { writeJson } from "./literal-style-io.ts";

assert.equal(process.version, nodeVersion, "deadline owner Node");
const environmentFile = process.env.GITHUB_ENV;
const artifacts = process.argv[2];
if (environmentFile === undefined || artifacts === undefined)
  throw new Error("Workflow environment and custody required");
const startedAt = Date.now();
const deadline = startedAt + 45 * 60 * 1000;
mkdirSync(artifacts, { recursive: true });
writeJson(join(artifacts, "deadline.started.json"), {
  startedAt,
  absoluteDeadlineMs: deadline,
  workMinutes: 45,
  hardJobMinutes: 60,
  preludeMaximumMinutes: 6,
  minimumPackagingMinutes: 9,
});
appendFileSync(environmentFile, `VIZE_LITERAL_WORK_DEADLINE_MS=${deadline}\n`);
