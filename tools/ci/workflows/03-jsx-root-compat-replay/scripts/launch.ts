/** One reviewed outer guardian, no detached nested groups, no native timing inference. */
import assert from "node:assert/strict";
import { closeSync, fsyncSync, openSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { captureProcessWithFiles } from "../../../../../.qualification/retained-process-capture.ts";
import { sha } from "./admission.ts";

const temporary = process.env.RUNNER_TEMP,
  token = process.env.NAPI_REPLAY_GITHUB_TOKEN;
assert(temporary && token);
const evidence = join(temporary, "jsx-root-compat-replay");
const secret = join(
  temporary,
  `jsx-replay-private-header-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
);
const fd = openSync(secret, "wx", 0o600);
try {
  writeFileSync(
    fd,
    `Authorization: Bearer ${token}\nAccept: application/vnd.github+json\nX-GitHub-Api-Version: 2022-11-28\n`,
  );
  fsyncSync(fd);
} finally {
  closeSync(fd);
}
delete process.env.NAPI_REPLAY_GITHUB_TOKEN;
const work = Number(process.env.NAPI_REPLAY_WORK_DEADLINE_MS);
const step = Number(process.env.NAPI_REPLAY_STEP_MINUTES);
assert(Number.isSafeInteger(work) && Number.isSafeInteger(step) && step > 0);
const cap = Math.min(work - Date.now() - 20_000, step * 60_000 - 20_000);
assert(Number.isSafeInteger(cap) && cap >= 30_000);
process.env.CANON_KEY_WORK_DEADLINE_MS = String(work);
const payloadDeadline = Date.now() + cap - 15_000;
const environment: NodeJS.ProcessEnv = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  LANG: "C",
  LC_ALL: "C",
  NAPI_REPLAY_HEADER_FILE: secret,
  NAPI_REPLAY_EVIDENCE: evidence,
  NAPI_REPLAY_PAYLOAD_DEADLINE_MS: String(payloadDeadline),
  NAPI_REPLAY_PLAN_SHA256: process.env.NAPI_REPLAY_PLAN_SHA256,
  NAPI_REPLAY_OWNED_SPAWN: join(evidence, "controller", "payload-spawn.json"),
};
const script = fileURLToPath(new URL("./replay.ts", import.meta.url));
const argv = [process.execPath, script];
let quiescent = false;
try {
  const result = captureProcessWithFiles({
    command: argv,
    supervisor: argv,
    cwd: process.cwd(),
    env: environment,
    rawDir: join(evidence, "controller"),
    stdoutFile: join(evidence, "controller.stdout.bin"),
    stderrFile: join(evidence, "controller.stderr.bin"),
    observerTimeoutMs: cap,
    phase: "existing-normal-napi-two-image-correctness",
    payloadKind: "preflight-wrapper",
  });
  quiescent = true;
  assert.equal(result.status, 0);
  assert.equal(result.signal, null);
  assert.equal(result.error, null);
  console.log(
    JSON.stringify({
      phase: "complete",
      stdoutSha256: sha(result.stdout),
      stderrSha256: sha(result.stderr),
    }),
  );
} finally {
  // Unknown group outcome keeps every physical root; this private header is
  // outside the upload tree and is never printed or included in a receipt.
  if (quiescent) unlinkSync(secret);
}
