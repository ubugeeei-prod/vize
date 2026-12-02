import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { invariant, writeJson } from "./values.ts";
const artifacts = process.argv[2],
  environment = process.env.GITHUB_ENV;
invariant(
  process.version === "v24.14.0" && artifacts !== undefined && environment !== undefined,
  "Pinned Node/deadline output required",
);
// Checkout3min + setupNode2min precede this named program. Conservatively
// deduct that whole prelude from the qualified30min work ceiling.
const now = Date.now(),
  deadline = Math.floor(now / 1000) * 1000 + 1440 * 1000;
mkdirSync(artifacts);
writeJson(join(artifacts, "deadline.json"), {
  startedAt: now,
  absoluteDeadline: deadline,
  preludeMaximumSeconds: 300,
  remainingWorkSeconds: 1440,
  qualifiedWorkCeilingSeconds: 1800,
  archiveSeconds: 300,
  hardJobSeconds: 2100,
  hardJobMarginSeconds: 60,
});
appendFileSync(environment, `NATIVE_SCRIPT_WORK_DEADLINE_EPOCH_SECONDS=${deadline / 1000}\n`);
