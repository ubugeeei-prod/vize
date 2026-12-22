// Protocol tests only. Image/environment envelopes below are synthetic and
// never uploaded as product qualification. The real source producer runs in Actions.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { compilerFiveCaseBundles } from "../../tools/support/compat/v1/compiler-five-case-receipts.ts";
import { sfcJsxFailureSite } from "../../tools/support/compat/v1/compiler-five-case-sfc-jsx.ts";
import {
  bunCompilerOracle,
  type CompilerPacket,
} from "../../tools/support/compat/v1/compiler-five-case-validation.ts";
import { admitV1Qualification } from "../../tools/support/compat/v1/qualification-admission.ts";
import { compilerHostReceipts } from "../../tools/support/compat/v1/compiler-host.ts";
import {
  attempt,
  bundle,
  configurations,
  context,
  identity,
  matrix,
  root,
  vaporFixtures,
} from "./support/v1-compiler-five-case.ts";

void test("script-only Vapor JSX requires the actual marker, lowering, refusals and click", () => {
  for (const kind of ["sfc-jsx", "sfc-tsx"] as const) {
    for (const edit of [
      (p: CompilerPacket) => {
        p.observations[0]!.jsx!.nativeCalls[0]!.options!.vapor = false;
      },
      (p: CompilerPacket) => {
        p.observations[0]!.jsx!.nativeModule!.code =
          p.observations[0]!.jsx!.nativeModule!.code.replace("__vapor", "other");
      },
      (p: CompilerPacket) => {
        p.observations[2]!.jsx!.nativeFailure = null;
      },
      (p: CompilerPacket) => {
        p.observations[6]!.reference.errors = [];
      },
      (p: CompilerPacket) => {
        p.observations[8]!.nativeRuntime!.clicked = "stale";
      },
    ]) {
      const changed = attempt(kind, "vapor");
      edit(changed.packet!);
      assert.throws(() => bundle([attempt(kind, "vapor"), changed], kind, "vapor"));
    }
  }
});

void test("each Vapor Node host must cover all four languages on its own image", () => {
  for (const runtimeNode of ["v22.23.2", "v24.21.0"]) {
    const families = configurations
      .filter((c) => c.vapor)
      .map(({ sourceKind, backend }) => {
        const selected = vaporFixtures[sourceKind];
        const attempts = [attempt(sourceKind, backend), attempt(sourceKind, backend)];
        for (const a of attempts) a.packet!.environment.node = runtimeNode;
        const owner = {
          ...context,
          sourceKind,
          backend,
          runtimeNode,
          fixtureSha256: selected.fixtureSha256,
        };
        return {
          context: owner,
          bundles: compilerFiveCaseBundles(root, matrix, owner, selected.oracle, attempts),
        };
      });
    const host = compilerHostReceipts(matrix, families);
    assert.equal(host.receipts.length, 20);
    const result = admitV1Qualification(
      matrix,
      identity,
      families.flatMap((f) => f.bundles),
      [host],
    );
    const complete = result.requiredRows.filter((r) => r.qualification === "complete");
    assert.equal(complete.length, 1);
    assert.equal(
      complete[0]!.id,
      `native-compiler/3.6+-vapor/vapor/node-${runtimeNode.slice(1, 3)}/x86_64-unknown-linux-gnu`,
    );
    assert.equal(complete[0]!.positive.length, 12);
    assert.equal(complete[0]!.negative.length, 8);
    assert.throws(() => compilerHostReceipts(matrix, families.slice(0, 3)));
    const mixed = structuredClone(families);
    mixed[2]!.context.backend = "vdom";
    assert.throws(() => compilerHostReceipts(matrix, mixed), /mixed compiler renderers/u);
    const replaced = structuredClone(families);
    replaced[3]!.context.binarySha256 = "f".repeat(64);
    assert.throws(() => compilerHostReceipts(matrix, replaced), /mixed compiler images/u);
  }
});

void test("Bun Vapor host binds every language and both engine and authored diagnostics", () => {
  const families = configurations
    .filter((c) => c.vapor)
    .map(({ sourceKind, backend }) => {
      const selected = vaporFixtures[sourceKind];
      const attempts = [attempt(sourceKind, backend), attempt(sourceKind, backend)];
      const owner = {
        ...context,
        sourceKind,
        backend,
        runtimeBun: "1.3.14",
        fixtureSha256: selected.fixtureSha256,
      };
      const produce = () => compilerFiveCaseBundles(root, matrix, owner, selected.oracle, attempts);
      for (const value of attempts) {
        Object.assign(value.packet!.environment, { node: "v24.3.0", bun: "1.3.14" });
      }
      assert.throws(produce);
      for (const value of attempts) {
        Object.assign(value.packet!, bunCompilerOracle(root, sourceKind, selected.oracle, backend));
      }
      const bundles = produce();
      const packet = attempts[1]!.packet!;
      const failure = packet.observations[2]!;
      const error = failure.reference.errors[0] as { line: number };
      error.line++;
      assert.throws(produce);
      error.line--;
      if (failure.jsx) {
        const native = failure.jsx.nativeFailure as Record<
          "line" | "column" | "originalLine" | "originalColumn",
          number
        >;
        for (const key of ["line", "column", "originalColumn"] as const) {
          native[key]++;
          assert.throws(produce);
          native[key]--;
        }
        // Only the transpiled line may move, and never past the source line.
        const { originalLine } = native;
        for (const outside of [0, 1.5, native.line + 1]) {
          native.originalLine = outside;
          assert.throws(produce);
        }
        native.originalLine = originalLine;
        packet.observations[0]!.jsx!.referenceModule!.code += " ";
        assert.throws(produce);
      }
      return { context: owner, bundles };
    });
  const host = compilerHostReceipts(matrix, families);
  assert.equal(host.receipts.length, 20);
  assert.ok(
    host.receipts.every(
      (r) => r.row === "native-compiler/3.6+-vapor/vapor/bun-1.3.14/x86_64-unknown-linux-gnu",
    ),
  );
});

void test("Vapor binds its active image on macOS and Windows for both CPU targets", () => {
  for (const platform of ["darwin", "win32"] as const) {
    for (const architecture of ["arm64", "x64"] as const) {
      const families = configurations
        .filter((c) => c.vapor)
        .map(({ sourceKind, backend }) => {
          const fixture = vaporFixtures[sourceKind];
          const owner = {
            ...context,
            sourceKind,
            backend,
            platform,
            architecture,
            runtimeNode: "v24.21.0",
            fixtureSha256: fixture.fixtureSha256,
          };
          const pair = [attempt(sourceKind, backend), attempt(sourceKind, backend)];
          const produce = () => compilerFiveCaseBundles(root, matrix, owner, fixture.oracle, pair);
          assert.throws(produce);
          for (const value of pair)
            Object.assign(value.packet!.environment, {
              platform,
              architecture,
              node: owner.runtimeNode,
              glibc: null,
            });
          return { context: owner, bundles: produce() };
        });
      const host = compilerHostReceipts(matrix, families);
      assert.equal(host.receipts.length, 20);
      const cpu = architecture === "arm64" ? "aarch64" : "x86_64";
      const suffix = platform === "darwin" ? "apple-darwin" : "pc-windows-msvc";
      assert.ok(
        host.receipts.every(
          (r) => r.row === `native-compiler/3.6+-vapor/vapor/node-24/${cpu}-${suffix}`,
        ),
      );
    }
  }
});

void test("the located Bun position is the plugin's own throw of a JSX error", () => {
  const { sourceURL, line, column } = sfcJsxFailureSite(root);
  const source = readFileSync(sourceURL, "utf8").split(/\r?\n/u);
  assert.equal(source[line - 1]!.slice(column - 1), "VizeSfcCompileError(");
  assert.equal(
    source[line - 2]!.trim(),
    "if (!(error instanceof VizeSfcCompileError)) throw error;",
  );
});
