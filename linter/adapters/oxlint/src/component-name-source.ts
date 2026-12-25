/** Original casing consumer custody and its reviewed finite successors. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  asArray,
  asRecord,
  asString,
  parseJson,
  type JsonRecord,
} from "../../../../.x/support/json-value.ts";
import { beforeRoleNames } from "../../../../.x/support/role-move-source.ts";

export const componentNameSuccessorPath =
  "linter/adapters/oxlint/src/component-name-source-successor.json";
const successorSha256 = "f55481c6c8da5d79b3d1f8d47b19a9fa10a6c18136aca749674358559c508616";
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

export function componentNameSource(
  root: string,
  read: (path: string) => Buffer = (path) => readFileSync(join(root, path)),
): { historical: Buffer; current: Buffer; successor: JsonRecord } {
  const metadata = read(componentNameSuccessorPath);
  assert.equal(hash(metadata), successorSha256);
  const successor = asRecord(parseJson(metadata.toString("utf8")));
  assert.equal(successor.schema, "vize.component-name-eslint.source-successor.v1");
  assert.equal(successor.path, "cli/vize/tests/lint_rule_options_casing_cli.rs");
  const descriptor = asRecord(successor.originalDescriptor);
  const descriptorBytes = read(asString(descriptor.path));
  assert.equal(descriptorBytes.length, descriptor.bytes);
  assert.equal(hash(descriptorBytes), descriptor.sha256);
  const historicalIdentity = asRecord(successor.historical);
  const historical = read(asString(historicalIdentity.snapshot));
  const latest = read(asString(successor.path));
  assert.equal(
    asRecord(asRecord(parseJson(descriptorBytes.toString("utf8"))).source).originalConsumerSha256,
    hash(historical),
  );
  for (const [kind, bytes] of [["historical", historical]] as const) {
    const identity = asRecord(successor[kind]);
    assert.equal(bytes.length, identity.bytes, kind);
    assert.equal(hash(bytes), identity.sha256, kind);
    assert.equal(
      createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"),
      identity.gitBlob,
      kind,
    );
  }
  let projected = historical.toString("utf8");
  for (const raw of asArray(successor.changes)) {
    const change = asRecord(raw);
    assert.equal(projected.split(asString(change.before)).length - 1, change.occurrences);
    projected = projected.replace(asString(change.before), asString(change.after));
  }
  const current = Buffer.from(projected);
  for (const [kind, bytes] of [
    ["current", current],
    ["latest", latest],
  ] as const) {
    const identity = asRecord(successor[kind]);
    assert.equal(bytes.length, identity.bytes, kind);
    assert.equal(hash(bytes), identity.sha256, kind);
    assert.equal(
      createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"),
      identity.gitBlob,
      kind,
    );
  }
  // The original names its crates as before the role move, while the reviewed
  // successor literals and the live consumer name them as they are now.
  for (const raw of asArray(successor.latestChanges)) {
    const change = asRecord(raw);
    const before = beforeRoleNames(asString(change.before));
    assert.equal(projected.split(before).length - 1, change.occurrences);
    projected = projected.replace(before, beforeRoleNames(asString(change.after)));
  }
  const recordedLatest = beforeRoleNames(latest.toString("utf8"));
  assert.equal(recordedLatest, projected, "only the reviewed finite successor literals may change");
  return { historical, current: Buffer.from(recordedLatest), successor };
}
