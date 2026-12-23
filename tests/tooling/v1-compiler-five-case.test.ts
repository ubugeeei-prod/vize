// Protocol tests only. Image/environment envelopes below are synthetic and
// never uploaded as product qualification. The real source producer runs in Actions.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

import type { CompilerAttempt } from "../../tools/support/compat/v1/compiler-five-case-receipts.ts";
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
  VDOM_SOURCE_KINDS,
} from "../../tools/support/compat/v1/compiler-five-case-plan.ts";
import { admitV1Qualification } from "../../tools/support/compat/v1/qualification-admission.ts";
import { readAutomationPrograms } from "./support/automation-source.ts";
import { assertGeneratedNativeProducts } from "../../tools/commands/release/v1-compiler-five-case.ts";
import {
  attempt,
  bundle,
  configurations,
  fixture,
  identity,
  matrix,
  root,
  selectFixture,
  typescriptFixture,
} from "./support/v1-compiler-five-case.ts";

void test("JavaScript and TypeScript receipts join only their ten actual selectors", () => {
  const bundles = [...bundle(), ...bundle([attempt("sfc-ts"), attempt("sfc-ts")], "sfc-ts")];
  const result = admitV1Qualification(matrix, identity, bundles, []);
  assert.equal(result.counts.admittedCaseSelectors, 10);
  assert.equal(result.counts.missingCaseSelectors, 460);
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
  assert.equal(result.counts.missingCaseSelectors, 450);
  assert.equal(result.counts.completeRequiredRows, 0);
  assert.equal(result.counts.blockingGaps, 7);
  assert.equal(result.releaseReady, false);
  for (const kind of VDOM_SOURCE_KINDS)
    for (const other of VDOM_SOURCE_KINDS)
      if (kind !== other) {
        const relabeled = [attempt(kind), attempt(kind)];
        for (const value of relabeled) value.packet!.sourceKind = other;
        assert.throws(() => bundle(relabeled, other));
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
  assert.equal(result.counts.missingCaseSelectors, 465);
  assert.equal(result.counts.completeRequiredRows, 0);
  assert.equal(result.counts.blockingGaps, 7);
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
  assert.ok(inventoryRuns.includes("tests/tooling/v1-compiler-five-case-families.test.ts"));
  assert.ok(
    inventoryRuns.includes("node tools/support/typescript/check-project.ts tools/tsconfig.json"),
  );
  assert.ok(
    inventoryRuns.includes("node tools/support/typescript/check-project.ts tests/tsconfig.json"),
  );
  const producer = workflow.jobs["compiler-vdom-five-case"];
  assert.equal(producer.needs, "inventory-contract");
  assert.equal(producer.strategy["fail-fast"], false);
  const isPrimary = (row: { arch: string; platform: string }) =>
    row.platform === "linux" && row.arch === "x64";
  const primary = producer.strategy.matrix.include.filter(isPrimary);
  assert.deepEqual(
    primary,
    configurations.map((cfg) => ({
      runner: "blacksmith-32vcpu-ubuntu-2404",
      platform: "linux",
      arch: "x64",
      backend: cfg.backend,
      "source-kind": cfg.sourceKind,
      fixture: cfg.fixture,
    })),
  );
  assert.deepEqual(
    producer.strategy.matrix.include.filter(
      (row: { arch: string; platform: string }) => !isPrimary(row),
    ),
    [
      ["linux", "arm64", "blacksmith-32vcpu-ubuntu-2404-arm"],
      ["darwin", "arm64", "blacksmith-12vcpu-macos-15"],
      ["darwin", "x64", "macos-15-intel"],
      ["win32", "x64", "blacksmith-32vcpu-windows-2025"],
      ["win32", "arm64", "windows-11-arm"],
    ].map(([platform, arch, runner]) => ({
      platform,
      arch,
      runner,
      backend: "vdom",
      "source-kind": "sfc-js",
      fixture: configurations[0]!.fixture,
    })),
  );
  assert.equal(producer.env.COMPILER_PLATFORM, "${{ matrix.platform }}");
  assert.equal(producer.env.COMPILER_ARCH, "${{ matrix.arch }}");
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
  assert.equal(bundles.if, "${{ matrix.platform == 'linux' && matrix.arch == 'x64' }}");
  assert.equal(bundles.with.path, ".qualification/v1-compiler-five-case/bundles/*.json");
  const raw = producer.steps.find(
    (step: { name?: string }) =>
      step.name === "Preserve both original process attempts and the actual source image",
  );
  for (const major of ["22", "24"]) {
    const host = producer.steps.find(
      (step: { name?: string }) =>
        step.name === "Publish verified Node " + major + " VDOM host receipts",
    );
    assert.ok(host.with.name.includes("${{ matrix.platform }}-${{ matrix.arch }}-node" + major));
    assert.ok(
      host.with.path.endsWith(
        "vdom-host-${{ matrix.platform }}-${{ matrix.arch }}-node" + major + ".json",
      ),
    );
  }
  assert.ok(raw.with.name.includes("${{ matrix.platform }}-${{ matrix.arch }}"));
  assert.equal(raw.if, "${{ !cancelled() }}");
  assert.match(raw.with.path, /npm\/native\/\*\.node/u);
  const alpine = workflow.jobs["compiler-musl"];
  assert.equal(alpine.needs, "inventory-contract");
  const alpineRuns = alpine.steps.map((step: { run?: string }) => step.run ?? "");
  const compile = alpineRuns.findIndex((run: string) => run.includes("--cross-compile"));
  const sync = alpineRuns.indexOf("node npm/native/scripts/sync-entrypoint.mjs");
  const observe = alpineRuns.findIndex((run: string) => run.includes("node:24-alpine@sha256:"));
  assert.ok(compile >= 0 && compile < sync && sync < observe);
  assert.deepEqual(
    alpine.strategy.matrix.include.map((row: { target: string }) => row.target),
    ["x86_64-unknown-linux-musl", "aarch64-unknown-linux-musl"],
  );
  // Admission downloads every host artifact with merge-multiple, so the
  // uploaded receipt filenames must never collide across jobs.
  const hostFiles = [producer, alpine].flatMap((job) =>
    job.steps
      .filter((step: { with?: Record<string, string> }) =>
        step.with?.name?.startsWith("v1-host-receipts-"),
      )
      .map((step: { with: Record<string, string> }) => path.posix.basename(step.with.path)),
  );
  assert.deepEqual(hostFiles, [
    "vdom-host-${{ matrix.platform }}-${{ matrix.arch }}-node24.json",
    "vdom-host-${{ matrix.platform }}-${{ matrix.arch }}-bun.json",
    "vdom-host-${{ matrix.platform }}-${{ matrix.arch }}-node22.json",
    "vdom-host-linux-${{ matrix.arch }}-musl-node24.json",
  ]);
  assert.equal(new Set(hostFiles).size, hostFiles.length);
  assert.deepEqual(workflow.jobs.admission.needs, [
    "inventory-contract",
    "compiler-vdom-five-case",
    "compiler-musl",
    "lsp-five-case",
    "vscode-jsx-five-case",
    "shipped-editors-five-case",
  ]);
  assert.equal(
    workflow.jobs.admission.if,
    "${{ !cancelled() && needs['inventory-contract'].result == 'success' }}",
  );
});
