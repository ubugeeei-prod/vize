import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { V1_CASES } from "./support-matrix.ts";
import {
  compilerFilename,
  compilerFiveCaseConfiguration,
  compilerFiveCaseInputs,
  expectedCompilerFailure,
  VDOM_MODES,
  VDOM_TOPOLOGIES,
  type VdomSourceKind,
} from "./compiler-five-case-plan.ts";
import { assertCompilerErrors } from "./compiler-five-case-runtime.ts";
import type { captureCompilerFiveCases } from "./compiler-five-case-worker.ts";

export type CompilerPacket = Awaited<ReturnType<typeof captureCompilerFiveCases>>;
export type CompilerOracle = Pick<CompilerPacket, "schema" | "versions" | "observations">;

export function fileSha256(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

interface FixtureManifest {
  schema: string;
  sourceKind?: VdomSourceKind;
  files: Record<string, string>;
  oracle: { path: string; sha256: string };
  baseline: { version: string; source: string; tag: string; nativeSha256: string };
}

export function readCompilerOracle(root: string, sourceKind: VdomSourceKind = "sfc-js") {
  const directory = path.join(root, compilerFiveCaseConfiguration(sourceKind).fixture);
  const manifestFile = path.join(directory, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as FixtureManifest;
  assert.equal(manifest.schema, "vize.v1-vdom-five-case-fixtures.v1");
  assert.equal(manifest.sourceKind ?? "sfc-js", sourceKind, "closed fixture source language");
  assert.equal(manifest.baseline.version, "0.885.0");
  assert.match(manifest.baseline.source, /^[0-9a-f]{40}$/u);
  assert.match(manifest.baseline.tag, /^[0-9a-f]{40}$/u);
  assert.match(manifest.baseline.nativeSha256, /^[0-9a-f]{64}$/u);
  assert.deepEqual(Object.keys(manifest.files).toSorted(), [
    "boundary.vue.txt",
    "positive.vue.txt",
    "runtime/package-lock.json",
    "runtime/package.json",
  ]);
  for (const [file, expected] of Object.entries(manifest.files))
    assert.equal(fileSha256(path.join(directory, file)), expected, `fixture custody: ${file}`);
  assert.equal(manifest.oracle.path, "oracle.json");
  const oracleFile = path.join(directory, manifest.oracle.path);
  assert.equal(fileSha256(oracleFile), manifest.oracle.sha256, "closed whole-packet oracle");
  const oracle = JSON.parse(readFileSync(oracleFile, "utf8")) as CompilerOracle;
  assertCompilerObservations(root, oracle, sourceKind);
  return {
    manifest,
    oracle,
    fixtureSha256: createHash("sha256").update(readFileSync(manifestFile)).digest("hex"),
  };
}

/** Check independently specified runtime, diagnostic and topology laws before any golden comparison. */
export function assertCompilerObservations(
  root: string,
  packet: CompilerOracle,
  sourceKind: VdomSourceKind = "sfc-js",
): void {
  compilerFiveCaseConfiguration(sourceKind);
  assert.equal(packet.schema, "vize.v1-vdom-five-case-observations.v1");
  assert.deepEqual(packet.versions, { compiler: "3.5.35", vue: "3.5.42", happyDom: "21.0.4" });
  const ids = VDOM_TOPOLOGIES.flatMap((topology) =>
    V1_CASES.flatMap((kind) => VDOM_MODES.map((mode) => `${topology}/${kind}/${mode}`)),
  );
  assert.deepEqual(
    packet.observations.map(({ id }) => id),
    ids,
    "all thirty ordered attempts",
  );
  for (const row of packet.observations) {
    const topology = VDOM_TOPOLOGIES.find((value) => value === row.topology);
    assert.ok(topology);
    const inputs = compilerFiveCaseInputs(root, topology, sourceKind);
    const expectedSource =
      row.case === "negative"
        ? inputs.negative
        : row.case === "boundary"
          ? inputs.boundary
          : row.case === "malformed-edit"
            ? inputs.malformed
            : inputs.positive;
    assert.equal(row.filename, compilerFilename(topology));
    assert.equal(row.source, expectedSource, `${row.id}: whole authored input`);
    assert.deepEqual(row.filesystem, {
      symlink: topology === "symlink",
      resolved: topology === "symlink" ? "target/Probe.vue" : row.filename,
    });
    assert.deepEqual(
      row.inputEdit,
      row.case === "malformed-edit"
        ? inputs.malformedEdit
        : row.case === "repair"
          ? inputs.repairEdit
          : null,
    );
    assert.equal(row.nativeFailure, null, `${row.id}: unexpected native exception`);
    assert.ok(row.native, `${row.id}: actual native result`);
    assertCompilerErrors(row.source, row.case, row.native);
    assert.ok(row.authoredProbe && typeof row.authoredProbe === "object");
    assert.deepEqual(
      Object.keys(row.authoredProbe),
      ["value"],
      `${row.id}: bidirectional authored mapping`,
    );
    assert.equal(row.reference.errors.length > 0, expectedCompilerFailure(row.case));
    if (expectedCompilerFailure(row.case)) {
      assert.equal(row.nativeRuntime, null);
      assert.equal(row.referenceRuntime, null);
    } else {
      const title = row.case === "boundary" ? ' title="雪🌸"' : "";
      const expected = {
        mounted: `<button${title}>1</button>`,
        clicked: `<button${title}>2</button>`,
        unmounted: "",
        warnings: [],
        error: null,
      };
      assert.deepEqual(row.nativeRuntime, expected, `${row.id}: native lifecycle`);
      assert.deepEqual(row.referenceRuntime, expected, `${row.id}: independent Vue lifecycle`);
    }
  }
}

export function assertCompilerOracle(
  root: string,
  packet: CompilerPacket,
  oracle: CompilerOracle,
  sourceKind: VdomSourceKind = "sfc-js",
): void {
  assert.equal(packet.sourceKind, sourceKind, "actual observed source language");
  assertCompilerObservations(root, packet, sourceKind);
  assert.deepEqual(
    { schema: packet.schema, versions: packet.versions, observations: packet.observations },
    oracle,
    "complete compiler packet changed",
  );
}
