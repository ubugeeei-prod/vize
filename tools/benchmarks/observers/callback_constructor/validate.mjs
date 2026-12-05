import assert from "node:assert/strict";
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { executor, save } from "./custody.mjs";
import { controlArguments } from "./control-plan.mjs";
import { guardJournal } from "./journal.mjs";
const owner = path.dirname(fileURLToPath(import.meta.url));
const evidence = path.join(
  realpathSync(process.env.GITHUB_WORKSPACE),
  "callback-constructor-evidence",
  "control-execution",
);
mkdirSync(evidence);
const manifest = {
    command_count: 0,
    purpose: "Node synthetic/structural controls only; no Vize guest",
  },
  persist = () => save(path.join(evidence, "manifest.json"), manifest),
  run = executor(evidence, manifest, persist);
persist();
try {
  run(
    "node-controls",
    process.execPath,
    controlArguments(owner),
    owner,
    process.env,
    300000,
    [0],
    false,
  );
  manifest.stream_guard = guardJournal(evidence, manifest.command_count);
  assert.equal(manifest.command_count, 1);
} catch (error) {
  manifest.failure = { message: error.message, stack: error.stack };
  process.exitCode = 1;
} finally {
  persist();
  for (const [stream, output] of [
    ["stdout", process.stdout],
    ["stderr", process.stderr],
  ])
    output.write(readFileSync(path.join(evidence, `node-controls.${stream}`)));
}
