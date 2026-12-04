// Pure JavaScript subset: the runner's pre-setup Node executes this via stdin.
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const temporary = process.env.RUNNER_TEMP;
assert(temporary && process.env.GITHUB_ENV && process.env.GITHUB_OUTPUT);
const evidence = join(temporary, "jsx-root-compat-replay");
if (process.env.NAPI_REPLAY_PHASE === "initialize") {
  const first = Date.now(),
    work = first + 12 * 60_000,
    job = first + 15 * 60_000;
  mkdirSync(evidence, { recursive: true });
  writeFileSync(
    join(evidence, "first-step-budget.json"),
    JSON.stringify({
      firstStepMs: first,
      workDeadlineMs: work,
      archiveDeadlineMs: job,
      workMinutes: 12,
      archiveReserveMinutes: 3,
      jobMinutes: 15,
      source: process.env.GITHUB_SHA,
      run: process.env.GITHUB_RUN_ID,
      attempt: process.env.GITHUB_RUN_ATTEMPT,
    }) + "\n",
    { flag: "wx" },
  );
  appendFileSync(
    process.env.GITHUB_ENV,
    `NAPI_REPLAY_WORK_DEADLINE_MS=${work}\nNAPI_REPLAY_ARCHIVE_DEADLINE_MS=${job}\n`,
  );
  appendFileSync(process.env.GITHUB_OUTPUT, "minutes=2\n");
} else {
  const archive = process.env.NAPI_REPLAY_PHASE === "archive";
  const deadline = Number(
    process.env[archive ? "NAPI_REPLAY_ARCHIVE_DEADLINE_MS" : "NAPI_REPLAY_WORK_DEADLINE_MS"],
  );
  const cap = Number(process.env.NAPI_REPLAY_NEXT_CAP);
  assert(Number.isSafeInteger(deadline) && Number.isSafeInteger(cap) && cap > 0);
  const minutes = Math.min(cap, Math.floor((deadline - Date.now() - 10_000) / 60_000));
  assert(minutes >= 1, "remaining fixed phase budget insufficient; no extension or payload launch");
  appendFileSync(process.env.GITHUB_OUTPUT, `minutes=${minutes}\n`);
}
