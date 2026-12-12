// Closed current-source regression admission for the original third-party #14745 inputs.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
type ReadFile = (side: "base" | "head", path: string) => Buffer | null;
export const VAPOR_TEMPLATE_CALL_CASE = {
  id: "compiler/vapor/template-call-receivers-14745",
  state: "active",
  adapter: "compiler-vapor-original-template-calls-rust-api-v1",
  targets: ["vapor-csr"],
  provenance: "https://github.com/ubugeeei-prod/vize/issues/14745",
  scope:
    "Complete source-built public Rust SFC adapter modules for nine reported positions and four scope/member/value controls, with independent Vue 3.6.0-rc.19 mounted runtime checks. This fixture registration itself grants no runtime, NAPI, SSR, native L4 or whole-product qualification credit.",
  sources: [
    {
      path: "crates/vize_atelier_core/src/codegen/document.rs",
      beforeSha256: "0e77b3ad5593c49aa8b9e6d43e2d91e6a960d1034ed2a93260b1327db1c6bb98",
      afterSha256: "a2c98935dc2d6a649feb4be4c7862d08709a9b1ec533e24db02889d872ab06cf",
      beforeFixture:
        "tests/_fixtures/differential/compiler/vapor-template-calls-14745/source-before/core_document.rs.txt",
    },
    {
      path: "crates/vize_atelier_core/src/codegen/rewrite_spans.rs",
      beforeSha256: "1d7b6b76b107d4b6d5ae1d028ac5d7566022165e021f6b1cf63fc47a84d8d193",
      afterSha256: "ddf93ebfb778c879c21fbba2ee11ab1855551a9c70b9e67ebdfb57df2cd175b4",
      beforeFixture:
        "tests/_fixtures/differential/compiler/vapor-template-calls-14745/source-before/core_rewrite_spans.rs.txt",
    },
    {
      path: "crates/vize_atelier_sfc/src/compile/tests/vapor.rs",
      beforeSha256: "a9c6712dd2044a2ae38cff8f0556b782dde4ce7011e24d06aacb5e79541194c3",
      afterSha256: "88aa28134810151b204aa60a301b55a0cec84e0da824f04b307b11cca6bad368",
      beforeFixture:
        "tests/_fixtures/differential/compiler/vapor-template-calls-14745/source-before/typed_vapor_tests.rs.txt",
    },
    {
      path: "crates/vize_atelier_vapor/src/generate/class_name.rs",
      beforeSha256: "183cd7e57a9563ec549c85eac134cfc96545c190876ddbf911cc6596d89a0461",
      afterSha256: "c6b0c40c4e24726a3f48564928607a3cf54f082ffc5c6c6bff10bb27132671e2",
      beforeFixture:
        "tests/_fixtures/differential/compiler/vapor-template-calls-14745/source-before/class_name.rs.txt",
    },
    {
      path: "crates/vize_atelier_vapor/src/generate/expression_retained.rs",
      beforeSha256: "4924f7ea5119a0b986fb32864b47344cf9a227ba0a183540fff27bd66899bcdd",
      afterSha256: "31d40e0b99d760881a18a80742f3b8b3d7440096f450f41d2d69d0fae04a324b",
      beforeFixture:
        "tests/_fixtures/differential/compiler/vapor-template-calls-14745/source-before/expression_retained.rs.txt",
    },
    {
      path: "crates/vize_atelier_vapor/src/generate/expression.rs",
      beforeSha256: "47df059d36d8b72e7d23bfb29a0aedf6cf1bdb503c3420492c9a58dbb02f8eb0",
      afterSha256: "e871759cd513f4531ad07ded47553f5489a5170c9b8dea3751b14ae11dac2766",
      beforeFixture:
        "tests/_fixtures/differential/compiler/vapor-template-calls-14745/source-before/expression.rs.txt",
    },
    {
      path: "crates/vize_atelier_vapor/src/generate/operations/events.rs",
      beforeSha256: "61813a9e4b6936f406b7045a92bac769749eec334ef66c6d0858564fbc97bc89",
      afterSha256: "b3b38b2a1caf3b022dda9ee7986673492e26a615ccedb543a6f15cd5b17ddf5b",
      beforeFixture:
        "tests/_fixtures/differential/compiler/vapor-template-calls-14745/source-before/events.rs.txt",
    },
    {
      path: "crates/vize_atelier_vapor/src/generate/spans.rs",
      beforeSha256: "26c3ef9884702566989dac2c8609031bbd9bdb9c497e50d877aef2b9e3e60e0d",
      afterSha256: "6ce1b753de7125d60a6ccc215112de1c45ffd60fb0b3396b6e89130b96b53c2f",
      beforeFixture:
        "tests/_fixtures/differential/compiler/vapor-template-calls-14745/source-before/spans.rs.txt",
    },
  ],
  input: {
    path: "tests/_fixtures/differential/compiler/vapor-template-calls-14745/inputs.json",
    sha256: "31eeb3b2472328ed4503aa20685fa17ba718efac365be57ff39afa09457ab902",
  },
  reference: {
    path: "tests/_fixtures/differential/compiler/vapor-template-calls-14745/modules.expected.json",
    sha256: "2a8a6eb384aa19627c9d6ee9f635e840af8f51c6d301f01167891ecbdc9c61e9",
  },
  predecessor: {
    path: "tests/_fixtures/differential/compiler/vapor-template-calls-14745/modules.predecessor.json",
    sha256: "545dec16391b91e3f5a11d91f7dc8cd695fe39bc9b1f877e71fd3f957a2ccfb5",
  },
  reporter: {
    path: "tests/_fixtures/differential/compiler/vapor-template-calls-14745/reporter.original.mjs.txt",
    sha256: "d420044340f515e5cf2490905438f5377490d5c016ffbb169d7b702da6fbf576",
  },
  runtime: {
    path: "tests/_fixtures/differential/compiler/vapor-template-calls-14745/runtime/package-lock.json",
    sha256: "122bdc8f6f350b072f62cc648f1069bab70659e3ff8de400e7c6c6e4b2d0ef96",
  },
  witness: {
    path: "crates/vize_atelier_sfc/tests/vapor_template_call_receivers.rs",
    sha256: "a036fa767342efceba4febffe53dad259e1699b67f9f72f5a3d0d494ae6d89ad",
    package: "vize_atelier_sfc",
    target: "vapor_template_call_receivers",
    selector: "template_calls_use_the_raw_setup_receiver_in_every_reported_position",
  },
} as const;
function pinned(read: ReadFile, side: "base" | "head", file: string, expected: string): void {
  const bytes = read(side, file);
  assert(
    bytes !== null && createHash("sha256").update(bytes).digest("hex") === expected,
    `missing/stale Vapor template call ${side} evidence: ${file}`,
  );
}
export function newVaporTemplateCallCases(
  previous: unknown,
  current: unknown,
  read: ReadFile,
  compilerPaths: readonly string[],
): string[] {
  const approved = VAPOR_TEMPLATE_CALL_CASE;
  if (previous !== undefined) {
    assert.deepEqual(previous, [approved], "unknown historical Vapor template call case");
    assert.deepEqual(current, previous, "historical Vapor template call case is immutable");
    return [];
  }
  if (current === undefined) return [];
  assert.deepEqual(current, [approved], "one closed original template call case is required");
  for (const source of approved.sources) {
    pinned(read, "base", source.path, source.beforeSha256);
    pinned(read, "head", source.path, source.afterSha256);
    pinned(read, "head", source.beforeFixture, source.beforeSha256);
  }
  for (const file of [
    approved.input,
    approved.reference,
    approved.predecessor,
    approved.reporter,
    approved.runtime,
    approved.witness,
  ])
    pinned(read, "head", file.path, file.sha256);
  assert.deepEqual(
    [...compilerPaths].sort(),
    approved.sources.map((source) => source.path).sort(),
    "complete Vapor template call source closure",
  );
  return [approved.id];
}
