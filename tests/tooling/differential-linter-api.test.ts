import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  currentReportReference,
  currentVIfVForHelpReference,
  loadLinterManifest,
  validateLinterReport,
} from "../differential/linter-api.ts";
import { sha256 } from "../differential/harness.mjs";
import { nativeArgv, NATIVE_APIS, validateNativeContract } from "../differential/linter-native.ts";
import { sourceInspectedDialectCoverage } from "../differential/source-dialect-coverage.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

void test("Vue 3 directive help selects only exact current-source history successors", () => {
  const producer = fs.mkdtempSync(path.join(os.tmpdir(), "vize-directive-help-owner-"));
  const catalog = "crates/vize_carton/src/i18n/en.json";
  const catalogPath = path.join(producer, catalog);
  const fixtureRoot = "crates/vize_patina/tests";
  fs.mkdirSync(path.dirname(catalogPath), { recursive: true });
  try {
    for (const name of [
      "h11-v-if-with-v-for-substring-identifier-is-not-a-re-982",
      "h11-v-if-with-v-for-real-identifier-reference-is-fla-982",
    ]) {
      const id = `linter/current-api/${name}`;
      const legacy = fs.readFileSync(
        path.join(repoRoot, `${fixtureRoot}/snapshots/integration__lint_history__${name}.snap`),
      );
      const body = legacy.subarray(legacy.indexOf(Buffer.from("\n---\n"), 4) + 5);
      const expected = fs.readFileSync(
        path.join(repoRoot, `${fixtureRoot}/fixtures/v-if-v-for-help-12020/${name}.txt`),
      );
      fs.writeFileSync(catalogPath, "{}");
      assert.deepEqual(currentVIfVForHelpReference(id, legacy, producer, "--current-api"), body);
      fs.copyFileSync(path.join(repoRoot, catalog), catalogPath);
      // Unrelated catalog changes do not change the relevant producer identity.
      const catalogJson = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
      catalogJson["some.unrelated.translation"] = "updated";
      fs.writeFileSync(catalogPath, JSON.stringify(catalogJson));
      assert.notDeepEqual(body, expected);
      assert.deepEqual(
        currentVIfVForHelpReference(id, legacy, producer, "--current-api"),
        expected,
      );
      assert.throws(() => currentVIfVForHelpReference(id, legacy, producer, "--report"));
      assert.throws(() =>
        currentVIfVForHelpReference(
          id,
          Buffer.concat([legacy, Buffer.from("changed")]),
          producer,
          "--current-api",
        ),
      );
    }
  } finally {
    fs.rmSync(producer, { recursive: true, force: true });
  }
});

void test("current report documentation references retain legacy source and exact selectors", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-report-docs-owner-"));
  const producer = path.join(directory, "producer");
  const referenceRoot = path.join(directory, "references");
  const source = "crates/vize_patina/src/output/shared.rs";
  const root = "tests/_fixtures/differential/linter/diagnostic-documentation-11818";
  const names = ["original-line-columns", "unicode-crlf-columns", "source-map-order-and-missing"];
  fs.mkdirSync(path.dirname(path.join(producer, source)), { recursive: true });
  fs.mkdirSync(path.join(referenceRoot, root), { recursive: true });
  try {
    const sourceBytes = fs.readFileSync(path.join(repoRoot, source));
    for (const name of names) {
      const id = `linter/report/${name}`;
      const legacy = fs.readFileSync(
        path.join(
          repoRoot,
          `crates/vize_patina/tests/snapshots/integration__report_history__${name}.snap`,
        ),
      );
      const before = legacy.subarray(legacy.indexOf(Buffer.from("\n---\n"), 4) + 5);
      const currentPath = path.join(root, `${name}.report.txt`);
      const current = fs.readFileSync(path.join(repoRoot, currentPath));
      fs.writeFileSync(path.join(referenceRoot, currentPath), current);
      fs.writeFileSync(path.join(producer, source), "unregistered historical source\n");
      assert.deepEqual(
        currentReportReference(id, legacy, producer, "--report", referenceRoot),
        before,
      );
      fs.writeFileSync(path.join(producer, source), sourceBytes);
      assert.deepEqual(
        currentReportReference(id, legacy, producer, "--report", referenceRoot),
        current,
      );
      assert.throws(() =>
        currentReportReference(id, legacy, producer, "--current-api", referenceRoot),
      );
      assert.throws(() =>
        currentReportReference(
          id,
          Buffer.concat([legacy, Buffer.from("changed")]),
          producer,
          "--report",
          referenceRoot,
        ),
      );
      fs.writeFileSync(
        path.join(referenceRoot, currentPath),
        Buffer.concat([current, Buffer.from("changed")]),
      );
      assert.throws(() => currentReportReference(id, legacy, producer, "--report", referenceRoot));
      fs.rmSync(path.join(referenceRoot, currentPath));
      assert.throws(() => currentReportReference(id, legacy, producer, "--report", referenceRoot));
      assert.deepEqual(
        currentReportReference(
          "linter/report/unregistered",
          legacy,
          producer,
          "--report",
          referenceRoot,
        ),
        before,
      );
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
const manifestPath = path.join(repoRoot, "tests/_fixtures/differential/linter/manifest.json");

void test("source inspection recognizes quoted and unquoted Pug template declarations", () => {
  for (const declaration of ['lang="pug"', "lang='pug'", "lang=pug"]) {
    const coverage = sourceInspectedDialectCoverage(
      [{ filename: "fixture.vue", source: `<template ${declaration}>\np hello\n</template>` }],
      "Pug declaration",
    );
    assert.deepEqual(coverage.evidence[0].dialects, ["vue3-sfc", "pug-template"]);
  }
});

void test("source inspection distinguishes TSRX from TSX and Vue", () => {
  const coverage = sourceInspectedDialectCoverage(
    [{ filename: "Example.tsrx", source: "export function Example() @{ <style>p{}</style> }" }],
    "TSRX extension",
  );
  assert.deepEqual(coverage, {
    state: "source-inspected",
    registryRef: null,
    evidence: [{ kind: "source-inspection", dialects: ["tsrx"], selector: "TSRX extension" }],
  });
});

void test("component filename history retains the eight original input and option witnesses", () => {
  const file = path.join(
    repoRoot,
    "crates/vize_patina/tests/fixtures/component-name-history/cases.json",
  );
  const bytes = fs.readFileSync(file);
  assert.equal(sha256(bytes), "fbfd90d83575d667de540ff6340be9f3d5a329ad40bbc5d4c971e709b19de9ac");
  const cases = JSON.parse(bytes.toString());
  assert.equal(new Set(cases.map((fixture: any) => fixture.id)).size, 8);
  assert.deepEqual(
    cases.map((fixture: any) => [fixture.filename, fixture.diagnostics]),
    [
      ["my-component.vue", 0],
      ["src/components/job-board.vue", 0],
      ["grid-2-col.vue", 0],
      ["my-Component.vue", 1],
      ["-my-component.vue", 1],
      ["my-component-.vue", 1],
      ["my--component.vue", 1],
      ["page.block.vue", 1],
    ],
  );
  const observedBodyHashes: Record<string, string> = {
    "valid-kebab-case": "851858b2f2cff8191db54118e95b2bd46f551d69a6cad5b599ed96e22ba08b05",
    "valid-kebab-case-with-path":
      "4f0390c8d67848d45361f82f873f7d84d3c23943a78bac2b8c5a5a1a7d45bbcc",
    "valid-kebab-case-with-digits":
      "32ed0c8796adb453e14fb7a5e79483c9065a8ae8d367784ac891326606fa0ba0",
    "invalid-mixed-kebab-and-pascal":
      "0898081b4f68ad94258d71e75617e0ddd3413e96bf1911df4a551affc3c343e8",
    "invalid-leading-hyphen": "40cb92c3b5acd6b99051cae6838cc1aaf07705587ad38af2f104115d4226012c",
    "invalid-trailing-hyphen": "ac5597a02352ac4ba878ac6212458bcf92dbc43a395c510ea5d3a4a545203971",
    "invalid-doubled-hyphen": "5a6979c8fa4aaf1b23706882bf85055809fdbf16e5b694a3f668e1ad42306f03",
    "invalid-dotted-name": "d1c44191a765719f2db3e224b2ce7e8ec85e536f6744e36d0ccd85043d7cb46c",
  };
  const registered = loadLinterManifest(manifestPath, repoRoot).cases;
  for (const fixture of cases) {
    const actual = registered.find(
      (entry: any) => entry.id === `linter/component-name/${fixture.id}`,
    );
    assert(actual);
    assert.deepEqual(actual.argv, ["--current-api"]);
    assert.equal(sha256(actual.input), sha256(Buffer.from(JSON.stringify(fixture))));
    assert.equal(sha256(actual.expected), observedBodyHashes[fixture.id]);
    assert.equal(fixture.history, "eaafa5a1f67883277407fcf1c5f3f2b2101ef2ed");
    assert.equal(fixture.source, "<div>Content</div>");
    assert.equal(fixture.entry, "template");
    assert.equal(fixture.rule, "vue/component-file-name-casing");
    assert.equal(fixture.vue_version, null);
    assert.equal(fixture.vapor, null);
    assert.equal(fixture.fixes, 0);
  }
});

void test("linter registry pins every authored input and complete oracle, including real fixes and reports", () => {
  const loaded = loadLinterManifest(manifestPath, repoRoot);
  assert.equal(loaded.cases.length, 904);
  const cohorts: Record<string, number> = {};
  for (const fixture of loaded.cases) {
    const cohort = fixture.id.split("/")[1];
    cohorts[cohort] = (cohorts[cohort] ?? 0) + 1;
    assert(fixture.expected.length > 0);
    assert(
      fixture.expected.includes(Buffer.from("Case {")) ||
        fixture.expected.includes(Buffer.from("(\n    Case {")),
    );
  }
  assert.deepEqual(cohorts, {
    "current-api": 873,
    "next-tick": 10,
    report: 4,
    "static-class": 9,
    "component-name": 8,
  });
  const fixed = loaded.cases.find((fixture: any) =>
    fixture.id.endsWith("static-class-utf8-fix-corrected"),
  );
  assert(fixed.expected.includes(Buffer.from("applications: [")));
  assert(fixed.expected.includes(Buffer.from("edits: [")));
  const report = loaded.cases.find(
    (fixture: any) => fixture.id === "linter/report/unicode-crlf-columns",
  );
  assert(
    report.expected.includes(Buffer.from("json:")) &&
      report.expected.includes(Buffer.from("text:")),
  );
});

void test("linter dialect coverage rejects labels that drift from pinned authored sources", () => {
  const source = path.dirname(manifestPath);
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "vize-linter-dialect-"));
  try {
    fs.cpSync(source, temporary, { recursive: true });
    const file = path.join(temporary, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
    manifest.cases[0].dialectCoverage.evidence[0].dialects = ["tsx"];
    fs.writeFileSync(file, JSON.stringify(manifest));
    assert.throws(
      () => loadLinterManifest(file, repoRoot),
      /dialect coverage must match pinned authored sources/,
    );
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});

void test("linter manifest rejects omitted/duplicate inputs, unregistered API and oracle inventory drift", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-linter-manifest-contract-"));
  const file = path.join(root, "manifest.json");
  const baseline = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  try {
    for (const mutate of [
      (manifest: any) => {
        manifest.cases = manifest.cases.filter(
          (fixture: any) => fixture.id !== "linter/current-api/ref-string-untyped",
        );
      },
      (manifest: any) => manifest.cases.push(manifest.cases[0]),
      (manifest: any) => {
        manifest.cohorts[0].api = "--private-parser";
      },
      (manifest: any) => {
        manifest.cohorts[0].cases.sha256 = "0".repeat(64);
      },
      (manifest: any) => {
        manifest.oracles.sha256 = "0".repeat(64);
      },
      (manifest: any) => {
        manifest.adapterOptions.fixes = "filtered";
      },
    ]) {
      const manifest = structuredClone(baseline);
      mutate(manifest);
      fs.writeFileSync(file, JSON.stringify(manifest));
      assert.throws(() => loadLinterManifest(file, repoRoot));
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

void test("linter result contract rejects omitted rows, incomplete retries and invented native acceptance", () => {
  const loaded = loadLinterManifest(manifestPath, repoRoot);
  // Synthetic rows validate rejection laws only; no binary is run and no actual
  // fixture/native acceptance is claimed by this contract test.
  const contract = Buffer.from(
    JSON.stringify({
      schema: "vize.linter-history-observer",
      version: 3,
      apis: ["--current-api", "--report", "--static-class"],
      preset: "Incremental",
      locale: "En",
      help: "Full",
      native: "configured-template-and-sfc",
      nativeApis: NATIVE_APIS,
    }) + "\n",
  );
  const nativeContract = Buffer.from(
    JSON.stringify({
      schema: "vize.linter-native-observer",
      version: 3,
      apis: NATIVE_APIS,
      owners: {
        template: "NativeLintComponent",
        sfc: { setup: "NativeSfcLintOwner", template: "NativeSfcTemplateOwner" },
      },
      entries: ["template", "sfc"],
      wholeOutput: "Case+Observation",
      fallback: false,
    }) + "\n",
  );
  const receipt = {
    source: { sourceRevision: "a".repeat(40) },
    probes: [
      {
        argv: ["--contract"],
        exitStatus: 0,
        stdoutBase64: contract.toString("base64"),
        sha256: sha256(contract),
      },
      {
        argv: ["--native-contract"],
        exitStatus: 0,
        stdoutBase64: nativeContract.toString("base64"),
        sha256: sha256(nativeContract),
      },
    ],
  };
  const rows = loaded.cases.map((fixture: any) => {
    const attempt = {
      stdoutBase64: fixture.expected.toString("base64"),
      stdoutSha256: sha256(fixture.expected),
      stderrBase64: "",
      stderrSha256: sha256(Buffer.alloc(0)),
      exitStatus: 0,
      signal: null,
      processError: null,
      referenceComparison: { state: "equal" },
    };
    return {
      id: fixture.id,
      target: "lint",
      legacy: {
        state: "completed",
        verdict: "matched-reference",
        argv: fixture.argv,
        inputSha256: sha256(fixture.input),
        attempts: [attempt, { ...attempt }],
      },
      native: {
        state: "failed",
        argv: nativeArgv(fixture),
        inputSha256: sha256(fixture.input),
        attempts: [],
        error: "synthetic rejection control has no native execution",
      },
      comparison: { state: "not-compared" },
    };
  });
  const baseline = {
    schema: "vize.differential.result",
    version: 1,
    product: "linter",
    sourceRevision: receipt.source.sourceRevision,
    manifestSha256: loaded.manifestSha256,
    buildReceipt: receipt,
    rows,
    summary: {
      plannedCases: loaded.cases.length,
      legacyMatches: loaded.cases.length,
      legacyFailures: 0,
      baselineDrift: 0,
      nativeUnsupported: 0,
      nativeFailures: loaded.cases.length,
      nativeHandled: 0,
      nativeEquivalent: 0,
      pairedComparisons: 0,
    },
  };
  validateLinterReport(loaded, baseline, receipt);
  for (const mutate of [
    (report: any) => report.rows.pop(),
    (report: any) => {
      report.rows[1] = report.rows[0];
    },
    (report: any) => report.rows[0].legacy.attempts.pop(),
    (report: any) => {
      report.rows[0].legacy.attempts[0].exitStatus = 1;
    },
    (report: any) => {
      report.rows[0].legacy.attempts[0].stdoutBase64 = "";
    },
    (report: any) => {
      report.rows[0].native.state = "completed";
    },
    (report: any) => {
      report.rows[0].native.state = "unsupported";
    },
    (report: any) => {
      report.rows[0].comparison.state = "equal";
    },
    (report: any) => {
      report.summary.nativeHandled = 1;
    },
  ]) {
    const report = structuredClone(baseline);
    mutate(report);
    assert.throws(() => validateLinterReport(loaded, report, receipt));
  }
});

void test("native linter probe rejects old or invented whole-product capability", () => {
  for (const native of ["unsupported", "complete-vue", "legacy-backed"]) {
    const bytes = Buffer.from(
      JSON.stringify({
        schema: "vize.linter-history-observer",
        version: 3,
        apis: ["--current-api", "--report", "--static-class"],
        preset: "Incremental",
        locale: "En",
        help: "Full",
        native,
        nativeApis: NATIVE_APIS,
      }),
    );
    assert.throws(() =>
      validateNativeContract({
        probes: [
          {
            argv: ["--contract"],
            exitStatus: 0,
            stdoutBase64: bytes.toString("base64"),
            sha256: sha256(bytes),
          },
        ],
      }),
    );
  }
});
