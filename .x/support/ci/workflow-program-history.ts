import assert from "node:assert/strict";
import { beforeRoleNames, roleFolderPath } from "../role-move-source.ts";
import { beforeNativeSmokeReleaseFile } from "../compat/github/native-smoke-release-payload-successor.ts";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { generatedBody } from "./generated-header.ts";
import transitions from "./workflow-program-history.json" with { type: "json" };

const beforeRoleBytes = (bytes: Buffer) => Buffer.from(beforeRoleNames(bytes.toString("utf8")));

type WorkflowName = keyof typeof transitions;
const digest = (bytes: Buffer) => createHash("sha256").update(generatedBody(bytes)).digest("hex");

/** Restore the one retired package in the exact reviewed native-smoke successor.
 * This only reconstructs historical evidence; it does not publish the retired package.
 */
function beforeApplicationRetirement(owner: string, current: Buffer): Buffer {
  if (
    owner !== "06-native-smoke" ||
    digest(current) !== "65fd7f88d02e3a12619758c13e1b45dfb7393f060b8a9603dd6e5426e1c38f7d"
  )
    return current;
  const source = current.toString("utf8");
  const boundary = "npm/framework/nuxt npm/compose/core";
  assert.equal(source.split(boundary).length, 2, "one retired application package boundary");
  return Buffer.from(source.replace(boundary, "npm/framework/nuxt npm/marquette npm/compose/core"));
}

/** Follow one reviewed format transition before applying an older whole-workflow byte contract. */
export function workflowPredecessor(
  owner: string,
  current: Buffer,
  read: (path: string) => Buffer | null,
): Buffer {
  // The records name every folder and crate as before the role folders.
  current = beforeRoleBytes(current);
  const liveRead = read;
  read = (file) => {
    const bytes = liveRead(roleFolderPath(file)) ?? liveRead(file);
    return bytes && (file.endsWith(".gz") ? bytes : beforeRoleBytes(bytes));
  };
  if (owner === "06-native-smoke") {
    current = beforeNativeSmokeReleaseFile(".github/workflows/06-native-smoke.yml", current);
    const originalRead = read;
    read = (file) => {
      const bytes = originalRead(file);
      return bytes && beforeNativeSmokeReleaseFile(file, bytes);
    };
  }
  assert.ok(Object.hasOwn(transitions, owner), "workflow has no registered byte contract");
  const transition = transitions[owner as WorkflowName];
  current = beforeApplicationRetirement(owner, current);
  const currentDigest = digest(current);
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
  current = beforeRoleBytes(current);
  if (owner === "06-native-smoke")
    current = beforeNativeSmokeReleaseFile(".github/workflows/06-native-smoke.yml", current);
  if (
    !Object.hasOwn(transitions, owner) ||
    digest(current) !== transitions[owner as WorkflowName].workflow
  )
    return current;
  return workflowPredecessor(owner, current, read);
}
