import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { generatedBody } from "./generated-header.ts";
import transitions from "./workflow-program-history.json" with { type: "json" };

type WorkflowName = keyof typeof transitions;
const digest = (bytes: Buffer) => createHash("sha256").update(generatedBody(bytes)).digest("hex");

const cliMaterializationStep =
  "      - name: Test CLI materialization identities\n" +
  "        if: github.event_name == 'workflow_dispatch' && inputs.host_only && inputs.target == 'darwin-arm64'\n" +
  "        run: cargo test --locked --profile ci -p vize_canon --lib cli_materialization_tests\n";
const cliMaterializationSlot =
  "      - name: Test native image token producer\n" +
  "        if: github.event_name == 'workflow_dispatch' && inputs.host_only && inputs.target == 'darwin-arm64'\n" +
  "        run: node --test tests/tooling/native-build-token.test.ts\n";
const buildCli = "      - name: Build CLI\n";

/** Reverse only the sealed additive CLI identity tests at their canonical producer slot. */
function registeredProgram(owner: string, current: Buffer): Buffer {
  if (
    owner !== "06-native-smoke" ||
    digest(current) !== "4ecaef4d4c2d11df96e50fd688dd822a0be25899af368db9473fdfbde5e9e452"
  )
    return current;
  const body = generatedBody(current).toString("utf8");
  const slot = cliMaterializationSlot + cliMaterializationStep + buildCli;
  assert.equal(body.split(slot).length, 2, "one canonical CLI identity test slot");
  const previous = Buffer.from(body.replace(slot, cliMaterializationSlot + buildCli));
  assert.equal(digest(previous), transitions[owner].workflow, "only the additive test step moves");
  return previous;
}

/** Follow one reviewed format transition before applying an older whole-workflow byte contract. */
export function workflowPredecessor(
  owner: string,
  current: Buffer,
  read: (path: string) => Buffer | null,
): Buffer {
  assert.ok(Object.hasOwn(transitions, owner), "workflow has no registered byte contract");
  const transition = transitions[owner as WorkflowName];
  const currentDigest = digest(registeredProgram(owner, current));
  if (currentDigest === transition.before) return generatedBody(current);
  assert.equal(currentDigest, transition.workflow, owner + ": unreviewed workflow revision");

  const closure = createHash("sha256");
  for (const file of transition.programs) {
    const bytes = read(file);
    assert.ok(bytes, "missing executable source: " + file);
    closure.update(file + "\0" + digest(bytes) + "\n");
  }
  assert.equal(closure.digest("hex"), transition.closure, owner + ": executable source changed");
  const archive = read("tests/_fixtures/tooling/named-workflow-programs/" + owner + ".yml.gz");
  assert.ok(archive, "missing historical workflow: " + owner);
  const original = gunzipSync(archive);
  assert.equal(digest(original), transition.before, owner + ": historical workflow changed");
  return original;
}

/** Let older validators inspect unknown revisions and independently enforce their original identities. */
export function priorRegisteredWorkflow(
  owner: string,
  current: Buffer,
  read: (path: string) => Buffer | null,
): Buffer {
  if (
    !Object.hasOwn(transitions, owner) ||
    digest(registeredProgram(owner, current)) !== transitions[owner as WorkflowName].workflow
  )
    return current;
  return workflowPredecessor(owner, current, read);
}
