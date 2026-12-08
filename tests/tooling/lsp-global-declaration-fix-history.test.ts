import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  expectedBuildIdentity,
  validateBuildReceipt,
  type BuildReceipt,
} from "../differential/build-receipt.ts";
import {
  loadHistoryManifest,
  runHistoryCase,
  validateHistoryCase,
} from "../differential/lsp-history.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const ids = new Set([
  "lsp/fix-history/ambient-global-component-props-3011",
  "lsp/fix-history/ambient-global-slot-host-3011",
  "lsp/fix-history/global-declaration-file-events-3013",
  "lsp/fix-history/global-declaration-excluded-and-nuxt-events-3015",
]);

function selectedCases() {
  const cases = loadHistoryManifest(root).cases.filter(({ data }) => ids.has(data.id));
  assert.equal(cases.length, ids.size);
  return cases;
}

type PackagePin = { version: string; files: { path: string; sha256: string }[] };
type ModuleModeOracle = {
  typescript: PackagePin;
  vue: PackagePin;
  runtimeDom: PackagePin;
  files: Record<string, string>;
  authoredPackageJson: null;
  providerTemplate: string;
  cases: {
    module: string;
    extension: string;
    levelType: string;
    exitCode: number;
    stdout: string;
  }[];
  earlierObservation: { archive: string; sha256: string };
};

void test("TypeScript preserves declaration module modes for global component authority", () => {
  const directory = path.join(
    root,
    "tests/_fixtures/differential/lsp-history/global-declaration-module-mode-3013",
  );
  const oracle = JSON.parse(
    fs.readFileSync(path.join(directory, "oracle.json"), "utf8"),
  ) as ModuleModeOracle;
  const require = createRequire(new URL("../package.json", import.meta.url));
  const typescript = path.dirname(require.resolve("typescript/package.json"));
  const vue = path.dirname(require.resolve("vue/package.json"));
  const vueRequire = createRequire(path.join(vue, "package.json"));
  const runtimeDom = path.dirname(vueRequire.resolve("@vue/runtime-dom/package.json"));
  for (const [directory, pin] of [
    [typescript, oracle.typescript],
    [vue, oracle.vue],
    [runtimeDom, oracle.runtimeDom],
  ] as const) {
    const installed = JSON.parse(fs.readFileSync(path.join(directory, "package.json"), "utf8")) as {
      version: string;
    };
    assert.equal(installed.version, pin.version);
    for (const file of pin.files)
      assert.equal(
        createHash("sha256")
          .update(fs.readFileSync(path.join(directory, file.path)))
          .digest("hex"),
        file.sha256,
        file.path,
      );
  }
  assert.equal(
    createHash("sha256")
      .update(fs.readFileSync(path.join(directory, oracle.earlierObservation.archive)))
      .digest("hex"),
    oracle.earlierObservation.sha256,
  );
  assert.equal(oracle.authoredPackageJson, null);
  for (const { data } of selectedCases())
    assert.equal(oracle.files["tsconfig.json"], data.files["tsconfig.json"]);
  assert.equal(oracle.cases.length, 9);
  for (const observation of oracle.cases) {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), "vize-global-module-mode-"));
    try {
      for (const [name, text] of Object.entries(oracle.files)) {
        const target = path.join(project, name);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, text.replace("level: number", `level: ${observation.levelType}`));
      }
      fs.writeFileSync(
        path.join(project, `src/components.${observation.extension}`),
        oracle.providerTemplate.replace("${module}", observation.module),
      );
      const modules = path.join(project, "node_modules");
      fs.mkdirSync(modules);
      const linkType = process.platform === "win32" ? "junction" : "dir";
      fs.symlinkSync(vue, path.join(modules, "vue"), linkType);
      fs.symlinkSync(path.join(path.dirname(vue), "@vue"), path.join(modules, "@vue"), linkType);
      const result = spawnSync(
        process.execPath,
        [path.join(typescript, "lib/tsc.js"), "--project", "tsconfig.json", "--pretty", "false"],
        { cwd: project, encoding: "utf8" },
      );
      assert.ifError(result.error);
      assert.equal(result.signal, null);
      assert.equal(result.status, observation.exitCode);
      assert.equal(result.stderr, "");
      assert.equal(result.stdout, observation.stdout);
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
    }
  }
});

void test("global declaration history preserves the original inputs and complete packets", () => {
  const cases = selectedCases();
  for (const [legacy, history] of [
    ["declared-global-component-props", "ambient-global-component-props-3011"],
    ["declared-global-slot-host", "ambient-global-slot-host-3011"],
  ]) {
    const directory = path.join(root, "tests/_fixtures/differential/lsp", legacy);
    const original = JSON.parse(fs.readFileSync(path.join(directory, "case.json"), "utf8")) as {
      entry: string;
      files: { runtimePath: string; source: string }[];
      initialDiagnostics: unknown[];
    };
    const retained = cases.find(({ data }) => data.id === `lsp/fix-history/${history}`);
    assert(retained);
    assert.deepEqual(
      retained.data.files,
      Object.fromEntries(
        original.files.map(({ runtimePath, source }) => [
          runtimePath,
          fs.readFileSync(path.join(directory, source), "utf8"),
        ]),
      ),
    );
    assert.deepEqual(retained.expected, [
      { step: 1, version: 1, diagnostics: original.initialDiagnostics },
    ]);
  }
});

void test("server request barriers reject empty, fractional and unsafe counts", () => {
  const selected = selectedCases().find(({ data }) =>
    data.steps.some((step) => "serverRequests" in step && step.waitForCount !== undefined),
  );
  assert(selected);
  for (const count of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    const invalid = structuredClone(selected.data);
    const step = invalid.steps.find(
      (candidate) => "serverRequests" in candidate && candidate.waitForCount !== undefined,
    );
    assert(step && "serverRequests" in step);
    step.waitForCount = count;
    assert.throws(() => validateHistoryCase(invalid), /positive safe server request count/);
  }
});

void test("source-built LSP reproduces global declaration lifecycle history", async (t) => {
  const binary = path.join(root, "target/ci", process.platform === "win32" ? "vize.exe" : "vize");
  const receipt = JSON.parse(
    fs.readFileSync(`${binary}.differential-build.json`, "utf8"),
  ) as BuildReceipt;
  validateBuildReceipt(receipt, expectedBuildIdentity(root));
  for (const { data, expected } of selectedCases()) {
    await t.test(data.id, async () => {
      const { records } = await runHistoryCase(data, binary, { capture: false, expected });
      assert.deepEqual(records, expected);
    });
  }
});
