// Shared protocol-test setup for the v1 compiler five-case tests. Envelopes
// here are synthetic and never uploaded as product qualification.
import path from "node:path";

import {
  compilerFiveCaseBundles,
  type CompilerAttempt,
  type CompilerReceiptContext,
} from "../../../tools/support/compat/v1/compiler-five-case-receipts.ts";
import { readCompilerOracle } from "../../../tools/support/compat/v1/compiler-five-case-validation.ts";
import {
  compilerFiveCaseConfiguration,
  VDOM_SOURCE_KINDS,
  type VdomSourceKind,
  type CompilerBackend,
} from "../../../tools/support/compat/v1/compiler-five-case-plan.ts";
import { buildV1SupportMatrix } from "../../../tools/support/compat/v1/support-matrix.ts";

export const root = path.resolve(import.meta.dirname, "../../..");
export const fixture = readCompilerOracle(root);
export const typescriptFixture = readCompilerOracle(root, "sfc-ts");
export const fixtures = {
  "sfc-js": fixture,
  "sfc-ts": typescriptFixture,
  "sfc-jsx": readCompilerOracle(root, "sfc-jsx"),
  "sfc-tsx": readCompilerOracle(root, "sfc-tsx"),
};
export const vaporFixtures = {
  "sfc-js": readCompilerOracle(root, "sfc-js", "vapor"),
  "sfc-ts": readCompilerOracle(root, "sfc-ts", "vapor"),
  "sfc-jsx": readCompilerOracle(root, "sfc-jsx", "vapor"),
  "sfc-tsx": readCompilerOracle(root, "sfc-tsx", "vapor"),
};
export const configurations = [
  ...VDOM_SOURCE_KINDS.map((kind) => compilerFiveCaseConfiguration(kind)),
  ...VDOM_SOURCE_KINDS.map((kind) => compilerFiveCaseConfiguration(kind, "vapor")),
];
export function selectFixture(sourceKind: VdomSourceKind, backend: CompilerBackend) {
  compilerFiveCaseConfiguration(sourceKind, backend);
  return backend === "vdom" ? fixtures[sourceKind] : vaporFixtures[sourceKind];
}
export const matrix = buildV1SupportMatrix();
export const identity = { candidate: "1".repeat(40), run: 44_000_000_000, runAttempt: 1 };
export const context: CompilerReceiptContext = {
  ...identity,
  sourceKind: "sfc-js",
  job: "protocol-test-only",
  fixtureSha256: fixture.fixtureSha256,
  dependencySha256: "2".repeat(64),
  binarySha256: "3".repeat(64),
  buildToken: "4".repeat(32),
};

export function attempt(
  sourceKind: VdomSourceKind = "sfc-js",
  backend: CompilerBackend = "vdom",
): CompilerAttempt {
  const selected = selectFixture(sourceKind, backend);
  return {
    status: 0,
    signal: null,
    processError: null,
    stdoutBase64: "",
    stderrBase64: "",
    packet: {
      ...structuredClone(selected.oracle),
      sourceKind,
      ...(backend === "vapor" ? { backend } : {}),
      nativeIdentity: {
        path: "/synthetic/never-a-product.node",
        sha256: context.binarySha256,
        token: context.buildToken,
      },
      environment: { node: "v24.14.0", platform: "linux", architecture: "x64", glibc: "2.39" },
      exceptionStacks: [],
    },
  };
}

export function bundle(
  attempts = [attempt(), attempt()],
  sourceKind: VdomSourceKind = "sfc-js",
  backend: CompilerBackend = "vdom",
) {
  const selected = selectFixture(sourceKind, backend);
  return compilerFiveCaseBundles(
    root,
    matrix,
    { ...context, sourceKind, backend, fixtureSha256: selected.fixtureSha256 },
    selected.oracle,
    attempts,
  );
}
