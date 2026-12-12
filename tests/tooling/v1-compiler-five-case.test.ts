// Protocol tests only. Image/environment envelopes below are synthetic and
// never uploaded as product qualification. The real source producer runs in Actions.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

import {
  compilerFiveCaseBundles,
  type CompilerAttempt,
  type CompilerReceiptContext,
} from "../../tools/support/compat/v1/compiler-five-case-receipts.ts";
import {
  readCompilerOracle,
  assertCompilerOracle,
  type CompilerPacket,
} from "../../tools/support/compat/v1/compiler-five-case-validation.ts";
import {
  authoredOffset,
  authoredPosition,
} from "../../tools/support/compat/v1/compiler-five-case-runtime.ts";
import {
  compilerFiveCaseConfiguration,
  VDOM_FIXTURE,
  VDOM_SOURCE_KINDS,
  type VdomSourceKind,
  type CompilerBackend,
} from "../../tools/support/compat/v1/compiler-five-case-plan.ts";
import { admitV1Qualification } from "../../tools/support/compat/v1/qualification-admission.ts";
import { buildV1SupportMatrix } from "../../tools/support/compat/v1/support-matrix.ts";
import { readAutomationPrograms } from "./support/automation-source.ts";
import { assertGeneratedNativeProducts } from "../../tools/commands/release/v1-compiler-five-case.ts";

const root = path.resolve(import.meta.dirname, "../..");
const fixture = readCompilerOracle(root);
const typescriptFixture = readCompilerOracle(root, "sfc-ts");
const fixtures = {
  "sfc-js": fixture,
  "sfc-ts": typescriptFixture,
  "sfc-jsx": readCompilerOracle(root, "sfc-jsx"),
  "sfc-tsx": readCompilerOracle(root, "sfc-tsx"),
};
const vaporFixtures = {
  "sfc-js": readCompilerOracle(root, "sfc-js", "vapor"),
  "sfc-ts": readCompilerOracle(root, "sfc-ts", "vapor"),
};
const configurations = [
  ...VDOM_SOURCE_KINDS.map((kind) => compilerFiveCaseConfiguration(kind)),
  ...(["sfc-js", "sfc-ts"] as const).map((kind) => compilerFiveCaseConfiguration(kind, "vapor")),
];
function selectFixture(sourceKind: VdomSourceKind, backend: CompilerBackend) {
  compilerFiveCaseConfiguration(sourceKind, backend);
  return backend === "vdom"
    ? fixtures[sourceKind]
    : vaporFixtures[sourceKind as "sfc-js" | "sfc-ts"];
}
const matrix = buildV1SupportMatrix();
const identity = { candidate: "1".repeat(40), run: 44_000_000_000, runAttempt: 1 };
const context: CompilerReceiptContext = {
  ...identity,
  sourceKind: "sfc-js",
  job: "protocol-test-only",
  fixtureSha256: fixture.fixtureSha256,
  dependencySha256: "2".repeat(64),
  binarySha256: "3".repeat(64),
  buildToken: "4".repeat(32),
};

function attempt(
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

function bundle(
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

void test("JavaScript and TypeScript receipts join only their ten actual selectors", () => {
  const bundles = [...bundle(), ...bundle([attempt("sfc-ts"), attempt("sfc-ts")], "sfc-ts")];
  const result = admitV1Qualification(matrix, identity, bundles, []);
  assert.equal(result.counts.admittedCaseSelectors, 10);
  assert.equal(result.counts.missingCaseSelectors, 430);
  assert.equal(result.counts.completeRequiredRows, 0);
  assert.equal(result.counts.blockingGaps, 6);
  assert.equal(result.releaseReady, false);
  assert.deepEqual(
    [
      ...new Set(
        result.caseSelectors
          .filter((row) => row.qualification === "complete")
          .map((row) => row.combinationId),
      ),
    ].toSorted(),
    ["compiler-vdom-vue3/sfc-js", "compiler-vdom-vue3/sfc-ts"],
  );
});

void test("a language label or TypeScript oracle cannot grant JavaScript packets TypeScript credit", () => {
  assert.throws(() => bundle([attempt(), attempt()], "sfc-ts"), /actual observed source language/u);
  const relabeled = [attempt(), attempt()];
  for (const value of relabeled) value.packet!.sourceKind = "sfc-ts";
  assert.throws(() => bundle(relabeled, "sfc-ts"), /whole authored input/u);
  assert.throws(() => compilerFiveCaseConfiguration("jsx"), /unknown compiler source kind/u);
  assert.throws(() => compilerFiveCaseConfiguration("../sfc-ts"), /unknown compiler source kind/u);
  const positive = typescriptFixture.oracle.observations[0]!;
  assert.match(positive.source, /<script setup lang="ts">/u);
  assert.match(positive.reference.code!, /ref<number>/u);
  assert.match(positive.reference.code!, /_ctx: any/u);
  assert.doesNotMatch(positive.native!.code, /ref<number>|_ctx: any/u);
  assert.deepEqual(positive.referenceRuntime, positive.nativeRuntime);
});

void test("all four SFC dialects join only twenty selectors and preserve every host and release gate", () => {
  const bundles = VDOM_SOURCE_KINDS.flatMap((kind) => bundle([attempt(kind), attempt(kind)], kind));
  const result = admitV1Qualification(matrix, identity, bundles, []);
  assert.equal(result.counts.admittedCaseSelectors, 20);
  assert.equal(result.counts.missingCaseSelectors, 420);
  assert.equal(result.counts.completeRequiredRows, 0);
  assert.equal(result.counts.blockingGaps, 6);
  assert.equal(result.releaseReady, false);
  for (const kind of VDOM_SOURCE_KINDS)
    for (const other of VDOM_SOURCE_KINDS)
      if (kind !== other) {
        const relabeled = [attempt(kind), attempt(kind)];
        for (const value of relabeled) value.packet!.sourceKind = other;
        assert.throws(() => bundle(relabeled, other));
      }
});

void test("six renderer/language families join only thirty selectors without host or release credit", () => {
  const bundles = configurations.flatMap(({ sourceKind, backend }) =>
    bundle([attempt(sourceKind, backend), attempt(sourceKind, backend)], sourceKind, backend),
  );
  const result = admitV1Qualification(matrix, identity, bundles, []);
  assert.equal(result.counts.admittedCaseSelectors, 30);
  assert.equal(result.counts.missingCaseSelectors, 410);
  assert.equal(result.counts.completeRequiredRows, 0);
  assert.equal(result.counts.blockingGaps, 6);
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

void test("renderer labels cannot grant another backend credit or unsupported Vapor JSX credit", () => {
  assert.throws(
    () => compilerFiveCaseConfiguration("sfc-js", "other"),
    /unknown compiler backend/u,
  );
  for (const kind of ["sfc-jsx", "sfc-tsx"])
    assert.throws(() => compilerFiveCaseConfiguration(kind, "vapor"), /Vapor producer/u);
  for (const kind of ["sfc-js", "sfc-ts"] as const) {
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

void test("Git checkouts preserve every pinned fixture with autocrlf enabled or disabled", () => {
  const temporary = mkdtempSync(path.join(os.tmpdir(), "vize-v1-checkout-custody-"));
  try {
    execFileSync("git", ["init", "-q", temporary]);
    cpSync(path.join(root, ".gitattributes"), path.join(temporary, ".gitattributes"));
    const directories = configurations.map((cfg) => cfg.fixture);
    for (const directory of directories)
      cpSync(path.join(root, directory), path.join(temporary, directory), {
        recursive: true,
        filter: (file) => path.basename(file) !== "node_modules",
      });
    execFileSync("git", ["-c", "core.autocrlf=false", "add", ".gitattributes", ...directories], {
      cwd: temporary,
    });
    for (const conversion of ["false", "true"]) {
      const checkout = path.join(temporary, `checkout-${conversion}`);
      execFileSync(
        "git",
        [
          "-c",
          `core.autocrlf=${conversion}`,
          "checkout-index",
          "--all",
          `--prefix=${checkout}${path.sep}`,
        ],
        { cwd: temporary },
      );
      for (const { sourceKind, backend } of configurations) {
        const checked = readCompilerOracle(checkout, sourceKind, backend);
        const expected = selectFixture(sourceKind, backend);
        assert.equal(checked.fixtureSha256, expected.fixtureSha256);
        assert.deepEqual(checked.oracle, expected.oracle);
      }
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});

void test("only the two actual native build products may differ from clean source inputs", () => {
  assertGeneratedNativeProducts([]);
  assertGeneratedNativeProducts(["npm/native/index.js", "npm/native/index.d.ts"]);
  for (const file of [
    "Cargo.lock",
    "crates/vize_vitrine/src/napi.rs",
    "npm/native/scripts/build-ci.mjs",
    "npm/native/other.js",
  ])
    assert.throws(
      () => assertGeneratedNativeProducts(["npm/native/index.d.ts", file]),
      /source input changed/u,
    );
});

void test("authored positions preserve zero-based UTF-16 columns and CRLF", () => {
  const source = "雪🌸a\r\nb";
  assert.deepEqual(authoredPosition(source, 3), { line: 1, column: 3 });
  assert.equal(authoredOffset(source, 1, 0), 0);
  assert.equal(authoredOffset(source, 1, 3), 3);
  assert.deepEqual(authoredPosition(source, 6), { line: 2, column: 0 });
  assert.equal(authoredOffset(source, 2, 0), 6);
});

void test("the frozen oracle covers all thirty actual case/topology/mode records", () => {
  assert.equal(fixture.oracle.observations.length, 30);
  for (const row of fixture.oracle.observations) {
    assert.ok(row.native);
    assert.equal(row.nativeFailure, null);
    assert.deepEqual(Object.keys(row.authoredProbe as object), ["value"]);
  }
});

void test("five partial selectors never grant another combination, host row or readiness", () => {
  const bundles = bundle();
  assert.equal(bundles.flatMap((row) => row.receipts).length, 5);
  const result = admitV1Qualification(matrix, identity, bundles, []);
  assert.equal(result.counts.admittedCaseSelectors, 5);
  assert.equal(result.counts.missingCaseSelectors, 435);
  assert.equal(result.counts.completeRequiredRows, 0);
  assert.equal(result.counts.blockingGaps, 6);
  assert.equal(result.releaseReady, false);
  assert.deepEqual(
    result.caseSelectors
      .filter((row) => row.qualification === "complete")
      .map((row) => row.combinationId),
    Array(5).fill("compiler-vdom-vue3/sfc-js"),
  );
});

void test("whole native output, ranges, ordering, input repairs and runtime observations cannot drift", () => {
  const mutations: Array<(packet: CompilerPacket) => void> = [
    (packet) => {
      packet.observations[0]!.native!.code += "\n// changed";
    },
    (packet) => {
      packet.observations[0]!.native!.css = ".unexpected {}";
    },
    (packet) => {
      packet.observations[0]!.native!.map += " ";
    },
    (packet) => {
      packet.observations[2]!.native!.errorDetails![0]!.column! += 1;
    },
    (packet) => {
      packet.observations[0]!.nativeRuntime!.clicked = "<button>99</button>";
    },
    (packet) => {
      packet.observations[0]!.native!.warnings.push("unexpected warning");
    },
    (packet) => {
      packet.observations[8]!.inputEdit!.after += " ";
    },
    (packet) => {
      packet.observations.reverse();
    },
    (packet) => {
      packet.observations.pop();
    },
    (packet) => {
      packet.observations[1] = packet.observations[0]!;
    },
  ];
  for (const mutate of mutations) {
    const changed = attempt();
    mutate(changed.packet!);
    assert.throws(() => assertCompilerOracle(root, changed.packet!, fixture.oracle));
    assert.throws(() => bundle([attempt(), changed]));
  }
});

void test("failed processes, stderr, foreign images and false runtime envelopes cannot emit receipts", () => {
  const mutations: Array<(value: CompilerAttempt) => void> = [
    (value) => {
      value.status = 1;
    },
    (value) => {
      value.signal = "SIGTERM";
    },
    (value) => {
      value.processError = "spawn failure";
    },
    (value) => {
      value.stderrBase64 = Buffer.from("unexpected stderr").toString("base64");
    },
    (value) => {
      value.packet = null;
    },
    (value) => {
      value.packet!.sourceKind = "sfc-ts";
    },
    (value) => {
      value.packet!.nativeIdentity.sha256 = "5".repeat(64);
    },
    (value) => {
      value.packet!.nativeIdentity.token = "6".repeat(32);
    },
    (value) => {
      value.packet!.environment.node = "v26.13.0";
    },
    (value) => {
      value.packet!.environment.platform = "darwin";
    },
    (value) => {
      value.packet!.environment.architecture = "arm64";
    },
    (value) => {
      value.packet!.environment.glibc = null;
    },
  ];
  for (const mutate of mutations) {
    const changed = attempt();
    mutate(changed);
    assert.throws(() => bundle([attempt(), changed]));
  }
  const changed = attempt();
  changed.stdoutBase64 = Buffer.from("different ordering").toString("base64");
  assert.throws(() => bundle([attempt(), changed]), /independent process behavior/u);
});

void test("edited fixtures and oracle files fail their custody checks without touching originals", () => {
  const temporary = mkdtempSync(path.join(os.tmpdir(), "vize-v1-fixture-custody-"));
  try {
    for (const { sourceKind, backend, fixture: fixtureDirectory } of configurations) {
      const destination = path.join(temporary, fixtureDirectory);
      cpSync(path.join(root, fixtureDirectory), destination, {
        recursive: true,
        filter: (file) => path.basename(file) !== "node_modules",
      });
      const source = path.join(destination, "positive.vue.txt");
      const original = readFileSync(source);
      writeFileSync(source, Buffer.concat([original, Buffer.from("\n")]));
      assert.throws(() => readCompilerOracle(temporary, sourceKind, backend), /fixture custody/u);
      writeFileSync(source, original);
      const oracle = path.join(destination, "oracle.json");
      writeFileSync(oracle, `${readFileSync(oracle, "utf8")}\n`);
      assert.throws(
        () => readCompilerOracle(temporary, sourceKind, backend),
        /closed whole-packet oracle/u,
      );
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});

void test("the real source producer uploads bundles before same-run partial admission", () => {
  const workflow = parse(
    readAutomationPrograms(".github/workflows/v1-supported-matrix.yml", "utf8"),
  );
  const inventoryRuns = workflow.jobs["inventory-contract"].steps
    .filter((step: { run?: string }) => step.run)
    .map((step: { run: string }) => step.run)
    .join("\n");
  assert.ok(
    inventoryRuns.includes("node tools/support/typescript/check-project.ts tools/tsconfig.json"),
  );
  assert.ok(
    inventoryRuns.includes("node tools/support/typescript/check-project.ts tests/tsconfig.json"),
  );
  const producer = workflow.jobs["compiler-vdom-five-case"];
  assert.equal(producer.needs, "inventory-contract");
  assert.equal(producer.strategy["fail-fast"], false);
  assert.deepEqual(producer.strategy.matrix.include, [
    ...configurations.map((cfg) => ({
      backend: cfg.backend,
      "source-kind": cfg.sourceKind,
      fixture: cfg.fixture,
    })),
  ]);
  assert.equal(producer.env.COMPILER_BACKEND, "${{ matrix.backend }}");
  assert.equal(producer.env.COMPILER_SOURCE_KIND, "${{ matrix.source-kind }}");
  assert.equal(producer.env.COMPILER_FIXTURE, "${{ matrix.fixture }}");
  assert.equal(producer.env.SOURCE_SHA, "${{ github.event.pull_request.head.sha || github.sha }}");
  const runs = producer.steps
    .filter((step: { run?: string }) => step.run)
    .map((step: { run: string }) => step.run);
  assert.ok(runs.includes("vp run --filter './npm/native' build:ci"));
  assert.ok(
    runs.includes('GITHUB_SHA="$SOURCE_SHA" node npm/native/scripts/native-build-receipt.mjs'),
  );
  assert.ok(runs.includes("node tools/commands/release/v1-compiler-five-case.ts"));
  assert.ok(
    producer.steps.some(
      (step: { with?: Record<string, string> }) => step.with?.["node-version"] === "24",
    ),
  );
  const bundles = producer.steps.find(
    (step: { name?: string }) => step.name === "Publish only verified five-case bundles",
  );
  assert.equal(
    bundles.with.name,
    "v1-five-case-bundle-${{ env.SOURCE_SHA }}-compiler-${{ matrix.backend }}-${{ matrix.source-kind }}-${{ github.run_attempt }}",
  );
  assert.equal(bundles.with.path, ".qualification/v1-compiler-five-case/bundles/*.json");
  const raw = producer.steps.find(
    (step: { name?: string }) =>
      step.name === "Preserve both original process attempts and the actual source image",
  );
  assert.equal(raw.if, "${{ !cancelled() }}");
  assert.match(raw.with.path, /npm\/native\/\*\.node/u);
  assert.deepEqual(workflow.jobs.admission.needs, [
    "inventory-contract",
    "compiler-vdom-five-case",
  ]);
  assert.equal(
    workflow.jobs.admission.if,
    "${{ !cancelled() && needs['inventory-contract'].result == 'success' }}",
  );
});
