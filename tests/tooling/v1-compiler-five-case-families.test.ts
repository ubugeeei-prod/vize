// Protocol tests only. Image/environment envelopes below are synthetic and
// never uploaded as product qualification. The real source producer runs in Actions.
import assert from "node:assert/strict";
import { test } from "node:test";

import { compilerFiveCaseBundles } from "../../tools/support/compat/v1/compiler-five-case-receipts.ts";
import {
  bunCompilerOracle,
  type CompilerPacket,
} from "../../tools/support/compat/v1/compiler-five-case-validation.ts";
import { compilerFiveCaseConfiguration } from "../../tools/support/compat/v1/compiler-five-case-plan.ts";
import { admitV1Qualification } from "../../tools/support/compat/v1/qualification-admission.ts";
import { compilerHostReceipts } from "../../tools/support/compat/v1/compiler-host.ts";
import {
  attempt,
  bundle,
  configurations,
  context,
  fixtures,
  identity,
  matrix,
  root,
  vaporFixtures,
} from "./support/v1-compiler-five-case.ts";

void test("eight renderer/language families join only forty selectors without host or release credit", () => {
  const bundles = configurations.flatMap(({ sourceKind, backend }) =>
    bundle([attempt(sourceKind, backend), attempt(sourceKind, backend)], sourceKind, backend),
  );
  const result = admitV1Qualification(matrix, identity, bundles, []);
  assert.equal(result.counts.admittedCaseSelectors, 40);
  assert.equal(result.counts.missingCaseSelectors, 430);
  assert.equal(result.counts.completeRequiredRows, 0);
  assert.equal(result.counts.blockingGaps, 7);
  assert.equal(result.releaseReady, false);
  assert.deepEqual(
    [
      ...new Set(
        result.caseSelectors
          .filter((row) => row.qualification === "complete")
          .map((row) => row.combinationId),
      ),
    ].toSorted(),
    configurations.map((cfg) => cfg.combination).toSorted(),
  );
});

void test("renderer labels cannot grant another backend credit", () => {
  assert.throws(
    () => compilerFiveCaseConfiguration("sfc-js", "other"),
    /unknown compiler backend/u,
  );
  for (const kind of ["sfc-js", "sfc-ts", "sfc-jsx", "sfc-tsx"] as const) {
    assert.throws(
      () => bundle([attempt(kind), attempt(kind)], kind, "vapor"),
      /actual observed renderer/u,
    );
    const relabeled = [attempt(kind), attempt(kind)];
    for (const value of relabeled) value.packet!.backend = "vapor";
    assert.throws(() => bundle(relabeled, kind, "vapor"));
    assert.throws(() => bundle([attempt(kind, "vapor"), attempt(kind, "vapor")], kind));
  }
});

void test("Vapor retains its complete compiler requests, aggregate authored diagnostics and independent lifecycle", () => {
  for (const kind of ["sfc-js", "sfc-ts"] as const) {
    const positive = vaporFixtures[kind].oracle.observations[0]!;
    assert.match(positive.source, /<script setup vapor/u);
    assert.equal(positive.nativeOptions!.vapor, true);
    assert.match(positive.native!.code, /defineVaporComponent/u);
    const negative = vaporFixtures[kind].oracle.observations[2]!;
    assert.equal(negative.native!.errorDetails![0]!.code, "VAPOR_TEMPLATE_ERROR");
    assert.equal(negative.native!.errorDetails![0]!.message, negative.native!.errors[0]);
    if (kind === "sfc-ts") assert.match(positive.reference.code!, /ref<number>/u);
    const mutations: Array<(packet: CompilerPacket) => void> = [
      (packet) => {
        packet.observations[0]!.nativeOptions!.vapor = false;
      },
      (packet) => {
        delete packet.observations[0]!.nativeOptions;
      },
      (packet) => {
        packet.observations[0]!.native!.code += " ";
      },
      (packet) => {
        packet.observations[0]!.native!.map += " ";
      },
      (packet) => {
        packet.observations[2]!.native!.errors[0] += " ";
      },
      (packet) => {
        packet.observations[2]!.native!.errorDetails![0]!.code = "X_V_ELSE_NO_ADJACENT_IF";
      },
      (packet) => {
        packet.observations[2]!.native!.errorDetails![0]!.column! += 1;
      },
      (packet) => {
        packet.observations[0]!.authoredProbe = { error: "missing map" };
      },
      (packet) => {
        packet.observations[0]!.reference.code += " ";
      },
      (packet) => {
        packet.observations[0]!.nativeRuntime!.clicked = "<button>1</button>";
      },
      (packet) => {
        packet.observations[0]!.referenceRuntime!.warnings.push(["unexpected"]);
      },
      (packet) => {
        packet.observations[8]!.inputEdit!.after += " ";
      },
    ];
    for (const mutate of mutations) {
      const changed = attempt(kind, "vapor");
      mutate(changed.packet!);
      assert.throws(() => bundle([attempt(kind, "vapor"), changed], kind, "vapor"));
    }
  }
});

void test("JSX and TSX keep raw SFC, native JSX and independent consumer modules closed", () => {
  for (const kind of ["sfc-jsx", "sfc-tsx"] as const) {
    const row = fixtures[kind].oracle.observations[0]!;
    assert.match(row.native!.code, /<span>\{count.value\}<\/span>/u);
    assert.match(row.reference.code!, /<span>\{count.value\}<\/span>/u);
    assert.doesNotMatch(row.jsx!.nativeModule!.code, /<span>/u);
    assert.match(row.jsx!.assembledModule!.code, /const _sfc_main =/u);
    assert.match(row.jsx!.assembledModule!.code, /export default _sfc_main;/u);
    assert.match(row.jsx!.nativeCalls[0]!.source, /const _sfc_main =/u);
    assert.match(row.jsx!.nativeModule!.code, /export default _sfc_main;/u);
    assert.doesNotMatch(row.jsx!.referenceModule!.code, /<span>/u);
    if (kind === "sfc-tsx") {
      assert.match(row.jsx!.referenceModule!.code, /ref<number>/u);
      assert.doesNotMatch(row.jsx!.nativeModule!.code, /ref<number>/u);
    }
    const mutations: Array<(packet: CompilerPacket) => void> = [
      (packet) => {
        delete packet.observations[0]!.jsx;
      },
      (packet) => {
        packet.observations[0]!.jsx!.nativeSfcCalls = [];
      },
      (packet) => {
        packet.observations[0]!.jsx!.nativeSfcCalls[0]!.result!.code += " ";
      },
      (packet) => {
        packet.observations[0]!.jsx!.compiledModule!.code += " ";
      },
      (packet) => {
        packet.observations[0]!.jsx!.assembledModule!.code = row.native!.code;
      },
      (packet) => {
        packet.observations[0]!.jsx!.assembledModule!.map = null;
      },
      (packet) => {
        packet.observations[0]!.jsx!.nativeCalls = [];
      },
      (packet) => {
        packet.observations[0]!.jsx!.nativeCalls[0]!.source += " ";
      },
      (packet) => {
        packet.observations[0]!.jsx!.nativeCalls[0]!.options!.lang = "js";
      },
      (packet) => {
        packet.observations[0]!.jsx!.nativeCalls[0]!.result!.code += " ";
      },
      (packet) => {
        packet.observations[0]!.jsx!.nativeCalls[0]!.result!.map += " ";
      },
      (packet) => {
        packet.observations[0]!.jsx!.nativeCalls[0]!.result!.errors.push("unexpected");
      },
      (packet) => {
        packet.observations[0]!.jsx!.nativeModule!.code += " ";
      },
      (packet) => {
        packet.observations[0]!.jsx!.nativeModule!.map!.mappings += ";";
      },
      (packet) => {
        packet.observations[0]!.jsx!.nativeProbe = { error: "map failure" };
      },
      (packet) => {
        packet.observations[0]!.jsx!.referenceModule!.code += " ";
      },
      (packet) => {
        packet.observations[0]!.jsx!.referenceModule!.map = null;
      },
      (packet) => {
        packet.observations[0]!.jsx!.nativeMessages.push({ level: "warn", args: ["unexpected"] });
      },
      (packet) => {
        packet.observations[2]!.jsx!.nativeCalls.push(structuredClone(row.jsx!.nativeCalls[0]!));
      },
      (packet) => {
        packet.observations[0]!.nativeRuntime!.clicked = "<button><span>1</span>2</button>";
      },
    ];
    for (const mutate of mutations) {
      const changed = attempt(kind);
      mutate(changed.packet!);
      assert.throws(() => bundle([attempt(kind), changed], kind));
    }
  }
});

void test("one VDOM host requires all authored selectors on one image, job and run attempt", () => {
  const families = configurations
    .filter((c) => c.backend === "vdom")
    .map(({ sourceKind, backend }) => ({
      context: {
        ...context,
        sourceKind,
        backend,
        fixtureSha256: fixtures[sourceKind].fixtureSha256,
      },
      bundles: bundle([attempt(sourceKind), attempt(sourceKind)], sourceKind),
    }));
  const host = compilerHostReceipts(matrix, families);
  const result = admitV1Qualification(
    matrix,
    identity,
    families.flatMap((f) => f.bundles),
    [host],
  );
  assert.equal(result.counts.completeRequiredRows, 1);
  assert.equal(result.releaseReady, false);
  const complete = result.requiredRows.filter((r) => r.qualification === "complete");
  assert.deepEqual(
    complete.map((r) => r.id),
    ["native-compiler/3.x/vdom/node-24/x86_64-unknown-linux-gnu"],
  );
  assert.equal(complete[0]!.positive.length, 12);
  assert.equal(complete[0]!.negative.length, 8);
  assert.throws(
    () => compilerHostReceipts(matrix, families.slice(0, 3)),
    /incomplete compiler coverage/u,
  );
  assert.throws(() => compilerHostReceipts(matrix, [...families, families[0]!]));
  for (const change of [
    { binarySha256: "a".repeat(64) },
    { buildToken: "a".repeat(32) },
    { candidate: "2".repeat(40) },
    { run: 1 },
    { runAttempt: 2 },
    { job: "other" },
    { fixtureSha256: "a".repeat(64) },
    { dependencySha256: "a".repeat(64) },
    { backend: "vapor" as const },
  ]) {
    const altered = structuredClone(families);
    Object.assign(altered[1]!.context, change);
    assert.throws(() => compilerHostReceipts(matrix, altered));
  }
});

void test("Node 22 requires a separate complete VDOM replay with one observed runtime", () => {
  const families = configurations
    .filter((cfg) => !cfg.vapor)
    .map(({ sourceKind, backend }) => {
      const attempts = [attempt(sourceKind), attempt(sourceKind)];
      for (const value of attempts) value.packet!.environment.node = "v22.22.0";
      return {
        context: {
          ...context,
          sourceKind,
          backend,
          runtimeNode: "v22.22.0",
          fixtureSha256: fixtures[sourceKind].fixtureSha256,
        },
        bundles: bundle(attempts, sourceKind),
      };
    });
  const host = compilerHostReceipts(matrix, families);
  assert.equal(host.receipts.length, 20);
  for (const receipt of host.receipts) {
    assert.equal(receipt.row, "native-compiler/3.x/vdom/node-22/x86_64-unknown-linux-gnu");
  }
  const foreign = structuredClone(families);
  foreign[0]!.context.runtimeNode = "v24.14.0";
  assert.throws(() => compilerHostReceipts(matrix, foreign));
  families[0]!.bundles = bundle();
  assert.throws(() => compilerHostReceipts(matrix, families));
});

void test("host selectors require the observed native image and runtime on both attempts", () => {
  for (const [platform, architecture, target] of [
    ["linux", "arm64", "aarch64-unknown-linux-gnu"],
    ["darwin", "arm64", "aarch64-apple-darwin"],
    ["darwin", "x64", "x86_64-apple-darwin"],
    ["win32", "x64", "x86_64-pc-windows-msvc"],
    ["win32", "arm64", "aarch64-pc-windows-msvc"],
  ] as const) {
    for (const runtimeNode of ["v22.22.0", "v24.14.0"]) {
      const families = configurations
        .filter((cfg) => !cfg.vapor)
        .map(({ sourceKind, backend }) => {
          const attempts = [attempt(sourceKind), attempt(sourceKind)];
          const fixture = fixtures[sourceKind];
          const identity = {
            ...context,
            sourceKind,
            backend,
            runtimeNode,
            platform,
            architecture,
            fixtureSha256: fixture.fixtureSha256,
          };
          const produce = () =>
            compilerFiveCaseBundles(root, matrix, identity, fixture.oracle, attempts);
          for (const value of attempts) value.packet!.environment.node = runtimeNode;
          assert.throws(produce);
          for (const value of attempts) value.packet!.environment.architecture = architecture;
          if (platform !== "linux") {
            assert.throws(produce);
            for (const value of attempts) value.packet!.environment.platform = platform;
            assert.throws(produce);
            attempts[0]!.packet!.environment.glibc = null;
            assert.throws(produce);
            attempts[1]!.packet!.environment.glibc = null;
          }
          return { context: identity, bundles: produce() };
        });
      const host = compilerHostReceipts(matrix, families);
      assert.equal(host.receipts.length, 20);
      for (const receipt of host.receipts) {
        assert.equal(
          receipt.row,
          `native-compiler/3.x/vdom/node-${runtimeNode.slice(1, 3)}/${target}`,
        );
      }
      Object.assign(families[1]!.context, { platform: platform === "darwin" ? "linux" : "darwin" });
      assert.throws(() => compilerHostReceipts(matrix, families), /mixed compiler platforms/u);
      Object.assign(families[1]!.context, {
        platform,
        architecture: architecture === "x64" ? "arm64" : "x64",
      });
      assert.throws(() => compilerHostReceipts(matrix, families), /mixed compiler architectures/u);
    }
  }
});

void test("Bun requires the pinned engine and complete authored diagnostics on both attempts", () => {
  for (const [platform, architecture, target] of [
    ["linux", "x64", "x86_64-unknown-linux-gnu"],
    ["win32", "x64", "x86_64-pc-windows-msvc"],
    ["win32", "arm64", "aarch64-pc-windows-msvc"],
  ] as const) {
    const families = configurations
      .filter((c) => !c.vapor)
      .map(({ sourceKind, backend }) => {
        const fixture = fixtures[sourceKind];
        const identity = {
          ...context,
          backend,
          sourceKind,
          runtimeBun: "1.3.14",
          platform,
          architecture,
          fixtureSha256: fixture.fixtureSha256,
        };
        const attempts = [attempt(sourceKind), attempt(sourceKind)];
        const produce = () =>
          compilerFiveCaseBundles(root, matrix, identity, fixture.oracle, attempts);
        assert.throws(produce);
        for (const value of attempts) {
          Object.assign(value.packet!, bunCompilerOracle(root, sourceKind, fixture.oracle));
          Object.assign(value.packet!.environment, { node: "v24.3.0", bun: "1.3.14" });
        }
        if (platform === "win32") {
          assert.throws(produce);
          for (const value of attempts)
            Object.assign(value.packet!.environment, { platform, architecture, glibc: null });
          attempts[1]!.packet!.environment.architecture = architecture === "x64" ? "arm64" : "x64";
          assert.throws(produce);
          attempts[1]!.packet!.environment.architecture = architecture;
        }
        const bundles = produce();
        assert.throws(
          () => bundle(attempts, sourceKind),
          "Bun's compatibility version cannot earn Node credit",
        );
        const second = attempts[1]!.packet!;
        second.environment.bun = "1.3.13";
        assert.throws(produce);
        second.environment.bun = "1.3.14";
        const error = second.observations.find((row) => row.reference.errors.length)!.reference
          .errors[0] as { line: number; loc: { start: { column: number } } };
        error.line++;
        assert.throws(produce);
        error.line--;
        error.loc.start.column++;
        assert.throws(produce);
        return { context: identity, bundles };
      });
    const host = compilerHostReceipts(matrix, families);
    assert.equal(host.receipts.length, 20);
    for (const receipt of host.receipts)
      assert.equal(receipt.row, "native-compiler/3.x/vdom/bun-1.3.14/" + target);
    families[0]!.context.runtimeBun = "1.3.13";
    assert.throws(() => compilerHostReceipts(matrix, families));
  }
});

void test("Alpine Node 24 requires the mapped musl loader in both processes on each architecture", () => {
  for (const [architecture, cpu] of [
    ["arm64", "aarch64"],
    ["x64", "x86_64"],
  ] as const) {
    for (const vapor of [false, true]) {
      const families = configurations
        .filter((cfg) => cfg.vapor === vapor)
        .map(({ sourceKind, backend }) => {
          const inputs = [attempt(sourceKind, backend), attempt(sourceKind, backend)];
          const fixture = (vapor ? vaporFixtures : fixtures)[sourceKind];
          const host = {
            ...context,
            backend,
            sourceKind,
            platform: "linux" as const,
            architecture,
            runtimeNode: "v24.14.0",
            libc: "musl" as const,
            fixtureSha256: fixture.fixtureSha256,
          };
          const produce = () => compilerFiveCaseBundles(root, matrix, host, fixture.oracle, inputs);
          for (const value of inputs) {
            Object.assign(value.packet!.environment, {
              architecture,
              node: host.runtimeNode,
              glibc: null,
            });
          }
          assert.throws(produce);
          const loader = "/lib/ld-musl-" + cpu + ".so.1";
          inputs[0]!.packet!.environment.muslLoader = loader;
          assert.throws(produce);
          inputs[1]!.packet!.environment.muslLoader = loader;
          const bundles = produce();
          inputs[1]!.packet!.environment.glibc = "2.39";
          assert.throws(produce);
          return { context: host, bundles };
        });
      const host = compilerHostReceipts(matrix, families);
      assert.equal(host.receipts.length, 20);
      assert.ok(
        host.receipts.every(
          (r) =>
            r.row ===
            "native-compiler/" +
              (vapor ? "3.6+-vapor/vapor" : "3.x/vdom") +
              "/node-24/" +
              cpu +
              "-unknown-linux-musl",
        ),
      );
      Object.assign(families[1]!.context, { libc: "glibc" });
      assert.throws(() => compilerHostReceipts(matrix, families));
    }
  }
});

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
        const native = failure.jsx.nativeFailure as { originalColumn: number };
        native.originalColumn++;
        assert.throws(produce);
        native.originalColumn--;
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
