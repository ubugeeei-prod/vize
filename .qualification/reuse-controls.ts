/** Pure negative controls. This module never runs a product, build or retained probe. */
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  authenticateArchive,
  authenticateMetadata,
  PRODUCER,
  type ReusedCli,
} from "./reuse-producer.ts";
import { assertNativeWitnesses } from "./invoke.ts";
import {
  assertProxySequence,
  createQualificationProxy,
  QUALIFICATION_IDS,
} from "./qualify-proxy.ts";
import { object } from "./schema.ts";
import { base, sha } from "./types.ts";

const run = {
  id: PRODUCER.run,
  run_attempt: 1,
  head_sha: PRODUCER.driver,
  status: "completed",
  conclusion: "failure",
  event: "workflow_dispatch",
  path: ".github/workflows/03-source-comparison.yml",
  repository: { id: PRODUCER.repositoryId, full_name: "ubugeeei-prod/vize" },
};
const artifact = {
  id: PRODUCER.artifact,
  name: PRODUCER.artifactName,
  size_in_bytes: PRODUCER.zipBytes,
  digest: `sha256:${PRODUCER.zipSha256}`,
  expired: false,
  workflow_run: {
    id: PRODUCER.run,
    head_sha: PRODUCER.driver,
    repository_id: PRODUCER.repositoryId,
  },
};
authenticateMetadata(run, artifact);
let metadataRefusals = 0;
for (const [field, value] of Object.entries(run)) {
  const changed = { ...run, [field]: typeof value === "number" ? 0 : "wrong" };
  assert.throws(() => authenticateMetadata(changed, artifact));
  metadataRefusals++;
}
for (const [field, value] of Object.entries(artifact)) {
  const changed = { ...artifact, [field]: typeof value === "number" ? 0 : "wrong" };
  assert.throws(() => authenticateMetadata(run, changed));
  metadataRefusals++;
}
for (const field of ["id", "head_sha", "repository_id"]) {
  assert.throws(() =>
    authenticateMetadata(run, {
      ...artifact,
      workflow_run: { ...artifact.workflow_run, [field]: "wrong" },
    }),
  );
  metadataRefusals++;
}
const owner = mkdtempSync(path.join(tmpdir(), "vize-project-reuse-control-"));
let archiveRefusals = 0,
  witnessRefusals = 0,
  proxyRefusals = 0;
try {
  const badZip = path.join(owner, "bad.zip");
  writeFileSync(badZip, "wrong");
  assert.throws(() => authenticateArchive(badZip, path.join(owner, "extracted")));
  archiveRefusals++;
  writeFileSync(badZip, Buffer.alloc(PRODUCER.zipBytes));
  assert.throws(() => authenticateArchive(badZip, path.join(owner, "wrong-digest")));
  archiveRefusals++;
  assertNativeWitnesses("required-negative-absence", []);
  assertNativeWitnesses("required-positive-check", [{ key: "actual-key" }, { key: null }]);
  for (const files of [[{ key: "actual-key" }], [{ key: null }], []]) {
    assert.throws(() => assertNativeWitnesses("required-positive-check", files));
    witnessRefusals++;
  }
  for (const files of [[{ key: "actual-key" }], [{ key: null }]]) {
    assert.throws(() => assertNativeWitnesses("required-negative-absence", files));
    witnessRefusals++;
  }
  for (const mode of ["required-negative-absence", "required-positive-check"] as const) {
    assert.throws(() =>
      assertNativeWitnesses(mode, [{ key: "actual-key" }, { key: null }], ["symlink.tsbuildinfo"]),
    );
    witnessRefusals++;
  }
  assertProxySequence([]);
  assertProxySequence(
    QUALIFICATION_IDS.map((_, index) => String(index).padStart(2, "0")),
    true,
  );
  for (const names of [
    ["01"],
    ["00", "00"],
    ["00", "02"],
    ["00", "../01"],
    Array.from({ length: 11 }, (_, index) => String(index).padStart(2, "0")),
  ]) {
    assert.throws(() => assertProxySequence(names));
    proxyRefusals++;
  }
  assert.throws(() => assertProxySequence(["00"], true));
  proxyRefusals++;
  const reference: unknown = JSON.parse(
    readFileSync(".qualification/negative-source-contracts.json", "utf8"),
  );
  assert(
    object(reference) &&
      object(reference.normalReference) &&
      object(reference.normalReference.base),
  );
  const normal = reference.normalReference.base;
  assert(
    typeof normal.tree === "string" &&
      typeof normal.sha256 === "string" &&
      typeof normal.bytes === "number",
  );
  const row: ReusedCli = {
    source: base,
    tree: normal.tree,
    cli: {
      path: path.join(owner, "base-vize"),
      sha256: normal.sha256,
      bytes: normal.bytes,
      copyMeaning: "byte-exact producer normal ELF",
    },
    producer: {
      run: PRODUCER.run,
      attempt: 1,
      driver: PRODUCER.driver,
      zipSha256: PRODUCER.zipSha256,
      entry: "base-vize",
      receiptPath: "unused-control-only",
      receiptSha256: "unused-control-only",
      sourcePath: "/original/base/target/x86_64-unknown-linux-gnu/release/vize",
    },
  };
  const proxy = createQualificationProxy("base", row, path.join(owner, "proxy"));
  assert.match(readFileSync(proxy, "utf8"), /runQualificationProxy/u); // Generate only; never execute.
  assert.throws(() =>
    createQualificationProxy(
      "base",
      { ...row, cli: { ...row.cli, sha256: "0".repeat(64) } },
      path.join(owner, "wrong-byte-authority"),
    ),
  );
  proxyRefusals++;
  const fullSource = readFileSync(".qualification/full-cli.ts", "utf8");
  assert(
    fullSource.includes("binary: records[side].cli.path,") &&
      fullSource.includes("executable: records[side].cli.path,"),
  );
  assert.equal(fullSource.includes("binary: proxy,"), false);
  assert.equal(fullSource.includes("createQualificationProxy("), false);
  const shippingSource = readFileSync(".qualification/shipping-reuse-driver.ts", "utf8");
  assert.equal(shippingSource.includes(".probe.path"), false);
  assert.equal(shippingSource.includes("kernel("), false);
  const workflow = readFileSync(".github/workflows/03-source-comparison.yml", "utf8");
  for (const forbidden of [
    "cargo test",
    "cargo zigbuild",
    "build-probes.ts",
    "rust-toolchain@",
    "setup-zig@",
    "node .qualification/driver.ts",
  ])
    assert.equal(workflow.includes(forbidden), false, forbidden);
  assert(workflow.includes("runs-on: blacksmith-16vcpu-ubuntu-2404"));
  mkdirSync("evidence/reuse-controls", { recursive: true });
  writeFileSync(
    "evidence/reuse-controls/complete.json",
    `${JSON.stringify(
      {
        metadataRefusals,
        archiveRefusals,
        witnessRefusals,
        proxyRefusals,
        positiveMetadata: 1,
        positiveWitnessModes: 2,
        positiveProxyPrefixes: 2,
        generatedNotExecutedProxy: sha(readFileSync(proxy)),
        measuredCallsDeclared: 2106,
        untouchedSemanticCallsDeclared: 40,
        totalNativeCallsDeclared: 2176,
        productInvocations: 0,
        rustBuilds: 0,
        diagnosticProbeInvocations: 0,
      },
      null,
      2,
    )}\n`,
  );
  console.log(
    JSON.stringify({
      metadataRefusals,
      archiveRefusals,
      witnessRefusals,
      proxyRefusals,
      productInvocations: 0,
      rustBuilds: 0,
    }),
  );
} finally {
  rmSync(owner, { recursive: true, force: true });
}
