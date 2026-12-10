import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { root } from "./paths.ts";
import { legacyRouterMetadataPredecessor } from "./experimental-router-legacy-metadata.ts";
import { lazyConstructorReturnPredecessor } from "./experimental-router-lazy-constructor-return.ts";
import { tsxPropValuesPredecessor } from "./experimental-router-tsx-prop-values-14166.ts";
import { publicInstancePropsPredecessor } from "./experimental-router-public-instance-props.ts";
import { assertCanonLeftoversGolden } from "./experimental-router-canon-leftovers.ts";
import { constructorNoInferPredecessor } from "./experimental-router-constructor-noinfer.ts";
import { instanceInputKeysPredecessor } from "./experimental-router-instance-input-keys.ts";
import { sharedUsageGatesPredecessor } from "./experimental-router-shared-usage-gates.ts";
import { unownedOwnedKeysPredecessor } from "./experimental-router-unowned-owned-keys.ts";

export const custody = path.join(
  root,
  "tests/_fixtures/differential/lsp/experimental-router-params-10518",
);

export function generatedGolden(
  expected: { generated: Record<"valid" | "invalid", { file: string; sha256: string }> },
  kind: "valid" | "invalid",
): string {
  const golden = expected.generated[kind];
  assert.match(
    golden.file,
    /^(?:lf|crlf|explicit)\.(?:valid|invalid)(?:\.canon-leftovers|\.instance-input-keys|\.unowned-owned-keys|\.constructor-noinfer|\.shared-usage-gates|\.with-defaults-undefined|\.jsx-union-spread|\.jsx-required-keys|\.public-instance-props|\.lazy-constructor-return|\.tsx-prop-values-14166|\.component-display-names)?\.virtual\.ts\.txt$/u,
  );
  const goldenBytes = fs.readFileSync(path.join(custody, golden.file));
  assert.equal(createHash("sha256").update(goldenBytes).digest("hex"), golden.sha256);
  const tsx = tsxPropValuesPredecessor(custody, golden, goldenBytes);
  const lazyReturn = lazyConstructorReturnPredecessor(custody, tsx.entry, tsx.bytes);
  const metadata = legacyRouterMetadataPredecessor(custody, lazyReturn.entry, lazyReturn.bytes);
  const publicProps = publicInstancePropsPredecessor(custody, metadata.entry, metadata.bytes);
  const gates = sharedUsageGatesPredecessor(custody, root, publicProps.entry, publicProps.bytes);
  const noinfer = constructorNoInferPredecessor(custody, root, gates.entry, gates.bytes);
  const ownedKeys = unownedOwnedKeysPredecessor(custody, root, noinfer.entry, noinfer.bytes);
  const predecessor = instanceInputKeysPredecessor(
    custody,
    root,
    ownedKeys?.entry ?? noinfer.entry,
    ownedKeys?.bytes ?? noinfer.bytes,
  );
  const entry = predecessor?.entry ?? publicProps.entry;
  const bytes = predecessor?.bytes ?? publicProps.bytes;
  const transitionFile = entry.file.replace(".canon-leftovers", "");
  const historicalReceipt = fs.readFileSync(path.join(custody, "integrated-current-11964.json"));
  assert.equal(
    createHash("sha256").update(historicalReceipt).digest("hex"),
    "5ed5d324fe566f4d5de43b31bd0e4695b1e6ce2fb359ee493e03d40b56fd54be",
  );
  const successor = JSON.parse(historicalReceipt.toString("utf8"));
  assert.equal(successor.schema, "vize.experimental-router-generated-transition.v1");
  assert.equal(successor.qualificationCredit, false);
  const transition = successor.entries.find((row: { file: string }) => row.file === transitionFile);
  assert.ok(transition);
  const sharedHelperReceipt = fs.readFileSync(
    path.join(custody, "shared-helper-preamble-20261106.json"),
  );
  assert.equal(
    createHash("sha256").update(sharedHelperReceipt).digest("hex"),
    "f79c2fe318ad3db71ef2643cf31c0a95225ccad3b287c24b9263cf22f39d5c79",
  );
  const sharedHelper = JSON.parse(sharedHelperReceipt.toString("utf8"));
  assert.equal(sharedHelper.schema, "vize.experimental-router-shared-helper-transition.v1");
  assert.equal(sharedHelper.qualificationCredit, false);
  assert.equal(sharedHelper.previous.path, "integrated-current-11964.json");
  assert.equal(
    sharedHelper.previous.sha256,
    createHash("sha256").update(historicalReceipt).digest("hex"),
  );
  const currentTransition = sharedHelper.entries.find(
    (row: { file: string }) => row.file === transitionFile,
  );
  assert.ok(currentTransition);
  assert.equal(currentTransition.previousSha256, transition.currentSha256);
  const strictExtraReceipt = fs.readFileSync(path.join(custody, "strict-extra-keys-20261107.json"));
  assert.equal(
    createHash("sha256").update(strictExtraReceipt).digest("hex"),
    "2a52bfcaa54ad93b2f28d425ba9eae2c5bed288a785858f7139fb04c1b0cf84a",
  );
  const strictExtra = JSON.parse(strictExtraReceipt.toString("utf8"));
  assert.equal(strictExtra.schema, "vize.experimental-router-strict-extra-keys-transition.v1");
  assert.equal(strictExtra.qualificationCredit, false);
  assert.equal(strictExtra.previous.path, "shared-helper-preamble-20261106.json");
  assert.equal(
    strictExtra.previous.sha256,
    createHash("sha256").update(sharedHelperReceipt).digest("hex"),
  );
  const strictTransition = strictExtra.entries.find(
    (row: { file: string }) => row.file === transitionFile,
  );
  assert.ok(strictTransition);
  assert.equal(strictTransition.previousSha256, currentTransition.currentSha256);
  const canonLeftovers = assertCanonLeftoversGolden(
    custody,
    root,
    entry,
    transitionFile,
    strictTransition,
    bytes,
  );
  if (!canonLeftovers) {
    assert.equal(strictTransition.currentSha256, entry.sha256);
  }
  const ownedReceipt = fs.readFileSync(path.join(custody, successor.ownedConstructor.path));
  assert.equal(
    createHash("sha256").update(ownedReceipt).digest("hex"),
    successor.ownedConstructor.sha256,
  );
  const owned = JSON.parse(ownedReceipt.toString("utf8")).entries.find(
    (row: { file: string }) => row.file === transitionFile,
  );
  assert.ok(owned);
  assert.equal(owned.beforeSha256, transition.baselineSha256);
  assert.equal(owned.afterSha256, transition.ownedConstructorSha256);
  const integratedSource = fs.readFileSync(path.resolve(custody, successor.integratedSource.path));
  assert.equal(
    createHash("sha256").update(integratedSource).digest("hex"),
    successor.integratedSource.sha256,
  );
  const current = goldenBytes.toString("utf8");
  const strictExtraSource = canonLeftovers
    ? fs.readFileSync(path.join(custody, transitionFile), "utf8")
    : current;
  assert.equal(strictExtraSource.includes(strictExtra.edit.before), false);
  assert.equal(strictExtraSource.split(strictExtra.edit.after).length, 2);
  assert.equal(strictExtraSource.includes(successor.currentEdit.before), false);
  assert.equal(strictExtraSource.split(successor.currentEdit.after).length, 2);
  return current;
}
