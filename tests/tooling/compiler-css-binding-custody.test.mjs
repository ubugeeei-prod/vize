import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { assertCompilerSuccessors } from "../../.x/commands/fixtures/compiler-successors.ts";
import {
  compilerCssApiReport,
  compilerCssApiSources,
  loadCompilerCssApiCases,
  newCompilerCssApiCases,
  onlyCompilerCssChanges,
} from "../differential/compiler-css-api.ts";
import {
  cssBindingProducerPaths,
  historicalCompilerCssPath,
} from "../differential/compiler-css-api-registry.ts";
import {
  analyzeLegacyFix,
  failingProducts,
  legacyProducts,
} from "../../.x/support/compat/github/report-legacy-fix-fixtures.ts";
import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";
import { recordedPath } from "../../.x/support/role-move-source.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const manifestPath = "tests/_fixtures/differential/compiler/manifest.json";
const read = (file) =>
  fs.existsSync(recordedSource(file)) ? fs.readFileSync(recordedSource(file)) : null;
const from = (revision, file) => {
  try {
    return execFileSync("git", ["show", `${revision}:${file}`], {
      cwd: root,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
};
const baseline = "3a3c8460f966fddbd8e1be4c083d460b24202f90",
  fixed = "91c25c1b4a2ea842705e4db321b6e92d2b70ba42";
// The CSS transform changed after admission; its admitted bytes are frozen
// under the byte-custody fixtures and must match the fixed revision.
const frozenProducer = "crates/vize_croquis/src/sfc/css_transform.rs";
const frozen = fs.readFileSync(path.join(root, "tests/_fixtures/byte-custody", frozenProducer));
assert.deepEqual(frozen, from(fixed, frozenProducer));
const before = JSON.parse(from(baseline, manifestPath)),
  // Only a value naming a present file goes back to its recorded path: case IDs
  // such as `compiler/sfc/...` read like the new folders but name no folder.
  current = JSON.parse(String(read(manifestPath)), (_key, value) =>
    typeof value === "string" && value && fs.existsSync(path.join(root, value))
      ? recordedPath(value)
      : value,
  );
// Keep the entire original envelope: future independent registrations cannot
// become part of the historical CSS-only source permission.
const cssOnly = Buffer.from(JSON.stringify({ ...before, cssApiCases: current.cssApiCases }));
const side = (side, file) =>
  side === "base"
    ? from(baseline, file)
    : file === manifestPath
      ? cssOnly
      : file === frozenProducer
        ? frozen
        : cssBindingProducerPaths.map(historicalCompilerCssPath).includes(file)
          ? from(fixed, file)
          : read(file);
const compilerDialectCoverage = {
  state: "source-inspected",
  registryRef: null,
  evidence: [
    {
      kind: "source-inspection",
      dialects: ["vue3-sfc", "html-template"],
      selector: "compiler-cli-ssr-v1 default Vue 3 dialect",
    },
  ],
};
const compilerDialectPromotionIds = new Set([
  "compiler/sfc/jsx-vapor-runtime-slots-6889",
  "compiler/sfc/scoped-checkout-stability-10067",
]);

// Rows whose reference bytes a later compiler fix re-pinned. Only the
// reference hash may differ; every other field keeps its custody.
const compilerReferenceRepins = new Map([
  ["compiler/sfc/vue2-preserve-comment-edges-10065", "#11593 merges slot VNode text runs"],
  ["compiler/sfc/generic-keyof-operands-skip-check", "#11698 erases TypeScript per authored piece"],
  ["compiler/sfc/generic-union-skip-check-11466", "#11698 erases TypeScript per authored piece"],
  ["compiler/sfc/package-import-prop-type-9894", "#11698 erases TypeScript per authored piece"],
  ["compiler/sfc/plain-script-import-10903", "#11698 erases TypeScript per authored piece"],
  ["compiler/sfc/root-text-patch-flag-10168", "#11698 erases TypeScript per authored piece"],
  ["compiler/sfc/scoped-slot-closure-10169", "#11698 erases TypeScript per authored piece"],
  ["compiler/sfc/sibling-script-import-reads-10616", "#11698 erases TypeScript per authored piece"],
  ["compiler/sfc/template-global-prefix-10927", "#11698 erases TypeScript per authored piece"],
  ["compiler/sfc/template-host-globals-10927", "#11698 erases TypeScript per authored piece"],
  ["compiler/sfc/template-ts-unscanned-erasure", "#11698 erases TypeScript per authored piece"],
  ["compiler/sfc/tsx-setup-jsx-bindings", "#11698 erases TypeScript per authored piece"],
  ["compiler/dialect/vue0-10-repeat", "SSR declares each resolved directive once in ssrRender"],
  ["compiler/dialect/vue0-11-repeat", "SSR declares each resolved directive once in ssrRender"],
]);

// Rows a later decision retired from the module-bytes pack; each stays absent.
const compilerRetiredRows = new Map([
  [
    "compiler/sfc/incomplete-script-setup-recovery-10200",
    "#6844: a <script setup> that does not parse fails to build; editors and type checks keep recovering",
  ],
]);

function withoutReferenceHash({ reference, ...row }) {
  const { sha256: _sha256, ...rest } = reference;
  return { ...row, reference: rest };
}

function assertPreservedCompilerCase(currentRow, originalRow) {
  // Independent fixes may append authenticated complete-module successors;
  // every field of the originally admitted row still keeps its custody.
  if (currentRow.currentReference || currentRow.referenceHistory?.length) {
    const compilerRoot = path.join(root, "tests/_fixtures/differential/compiler");
    assert.equal(
      createHash("sha256")
        .update(fs.readFileSync(path.join(compilerRoot, currentRow.reference.path)))
        .digest("hex"),
      currentRow.reference.sha256,
      "the original complete reference stays byte-exact",
    );
    assertCompilerSuccessors(compilerRoot, currentRow);
    currentRow = { ...currentRow };
    delete currentRow.currentReference;
    delete currentRow.referenceHistory;
  }
  if (compilerReferenceRepins.has(originalRow.id)) {
    assert.deepEqual(withoutReferenceHash(currentRow), withoutReferenceHash(originalRow));
    return;
  }
  if (!compilerDialectPromotionIds.has(originalRow.id)) {
    assert.deepEqual(currentRow, originalRow);
    return;
  }
  const { dialectCoverage, ...currentCustody } = currentRow;
  assert.deepEqual(currentCustody, originalRow);
  assert.deepEqual(dialectCoverage, compilerDialectCoverage);
}

await test("binding registration preserves every previous compiler row and pins its real source-before packet without changing source roles", () => {
  const oldCss = before.cssApiCases,
    newCss = current.cssApiCases;
  // Preserve actual existing rows while allowing independent compiler campaigns
  // to append their own genuine cases and runtime packs.
  for (const row of before.cases) {
    const currentRow = current.cases.find((candidate) => candidate.id === row.id);
    if (compilerRetiredRows.has(row.id)) assert.equal(currentRow, undefined);
    else assertPreservedCompilerCase(currentRow, row);
  }
  const scoped = structuredClone(
    current.cases.find((row) => row.id === "compiler/sfc/scoped-checkout-stability-10067"),
  );
  scoped.dialectCoverage.evidence[0].selector = "foreign selector";
  assert.throws(() =>
    assertPreservedCompilerCase(
      scoped,
      before.cases.find((row) => row.id === scoped.id),
    ),
  );
  // A re-pinned row still keeps every field but its reference hash.
  for (const id of compilerReferenceRepins.keys()) {
    const repinned = structuredClone(current.cases.find((row) => row.id === id));
    repinned.reference.path = "foreign/module.expected.txt";
    assert.throws(() =>
      assertPreservedCompilerCase(
        repinned,
        before.cases.find((row) => row.id === id),
      ),
    );
  }
  const successor = current.cases.find(
    (row) => row.id === "compiler/sfc/vue2-preserve-boundaries-9886",
  );
  const predecessor = before.cases.find((row) => row.id === successor.id);
  assert.ok(successor.currentReference);
  for (const change of [
    (row) => {
      row.currentReference.supersedesSha256 = "0".repeat(64);
    },
    (row) => {
      row.currentReference.sha256 = "0".repeat(64);
    },
    (row) => {
      row.inputs.files[0].role = "foreign-role";
    },
    (row) => {
      row.adapters.native = "foreign-adapter";
    },
  ]) {
    const changed = structuredClone(successor);
    change(changed);
    assert.throws(() => assertPreservedCompilerCase(changed, predecessor));
  }
  for (const pack of before.runtimePacks) {
    const live = current.runtimePacks.find((candidate) => candidate.path === pack.path);
    // A pack that names its sources is compared with the names they had then.
    const named = String(read(`tests/_fixtures/differential/compiler/${pack.path}`)).replace(
      /(?<=")[\w.@-]+(?:\/[\w.@-]+)+(?=")/gu,
      (name) => (fs.existsSync(path.join(root, name)) ? recordedPath(name) : name),
    );
    const sha256 = createHash("sha256").update(named).digest("hex");
    assert.deepEqual({ ...live, sha256 }, pack);
  }
  assert.deepEqual(newCss.slice(0, oldCss.length), oldCss);
  const loaded = loadCompilerCssApiCases(newCss, read);
  const entry = loaded.find((row) => row.id === "compiler/css/v-bind-source-map-10712");
  assert.ok(entry);
  assert.deepEqual(entry.before, {
    code: ".a {\n  color: var(--123abc-theme);\n}\n\n.b {\n  color: #00f;\n}\n",
    cssVars: ["theme"],
    errors: [],
    warnings: [],
  });
  assert.deepEqual(JSON.parse(entry.after.map), {
    version: 3,
    file: "style.css",
    names: [],
    sources: ["style.css"],
    sourcesContent: [entry.source],
    mappings: "AAAA;;;;AAAuB",
  });
  const report = compilerCssApiReport(loaded);
  assert.equal(report.plannedCases, 2);
  assert.equal(report.nativeHandled, 0);
  assert.equal(report.nativeEquivalent, 0);
  assert.equal(report.pairedComparisons, 0);
  assert.equal(report.genericCliUnsupported, 2);
  assert.deepEqual(report.rows[1], {
    id: entry.id,
    state: "source-inspected",
    genericCli: "unsupported-css-api",
    wholeProductNative: "unsupported",
    inputSha256: createHash("sha256").update(entry.source).digest("hex"),
    sourceBeforeSha256: entry.beforeSha256,
    sourceAfterSha256: entry.sourceAfterSha256,
    witness: { runner: "tests/native/css-v-bind-source-maps.mjs", requestCount: 40 },
  });
});

await test("binding source gate admits only actual newly registered exact source pairs and refuses unrelated compiler work", () => {
  const ids = newCompilerCssApiCases(before.cssApiCases, current.cssApiCases, side);
  assert.deepEqual(ids, ["compiler/css/v-bind-source-map-10712"]);
  const admitted = compilerCssApiSources(ids);
  assert.deepEqual([...admitted], cssBindingProducerPaths);
  assert.equal(onlyCompilerCssChanges(cssBindingProducerPaths, admitted), true);
  const request = {
    title: "fix(css): preserve binding source origins",
    paths: cssBindingProducerPaths,
    readFile: side,
  };
  assert.deepEqual(failingProducts(analyzeLegacyFix(request)), []);
  const actualChanged = execFileSync("git", ["diff", "--name-only", baseline, fixed], {
    cwd: root,
    encoding: "utf8",
  })
    .trim()
    .split("\n");
  assert.deepEqual(
    failingProducts(analyzeLegacyFix({ ...request, paths: actualChanged })),
    [],
    "all actual producer source changes must be certified, including cfg(test) modules",
  );
  for (const file of cssBindingProducerPaths)
    assert.deepEqual(legacyProducts([file]), ["compiler"]);
  for (const extra of [
    "crates/vize_atelier_sfc/src/style.rs",
    "crates/vize_atelier_ssr/src/compile.rs",
  ]) {
    assert.equal(onlyCompilerCssChanges([...cssBindingProducerPaths, extra], admitted), false);
    assert.deepEqual(
      failingProducts(analyzeLegacyFix({ ...request, paths: [...cssBindingProducerPaths, extra] })),
      ["compiler"],
    );
  }
  for (const actual of ["base", "head"])
    for (const file of cssBindingProducerPaths)
      assert.throws(() =>
        newCompilerCssApiCases(before.cssApiCases, current.cssApiCases, (which, name) =>
          which === actual && name === historicalCompilerCssPath(file)
            ? Buffer.from("foreign")
            : side(which, name),
        ),
      );
});

await test("binding before receipts and whole maps cannot be substituted, relabeled or awarded native or generic CLI credit", () => {
  for (const file of current.cssApiCases[1].inputs.files)
    assert.throws(() =>
      loadCompilerCssApiCases(current.cssApiCases, (name) =>
        name === `tests/_fixtures/differential/compiler/v-bind-source-map-10712/${file.path}`
          ? Buffer.from("{}")
          : read(name),
      ),
    );
  for (const mutate of [
    (row) => {
      row.witness.requestCount = 39;
    },
    (row) => {
      row.witness.runner = "tests/native/css-compile-source-maps.mjs";
    },
    (row) => {
      row.genericCli = "completed";
    },
    (row) => {
      row.nativeCompatibility = "completed";
    },
    (row) => {
      row.adapter = "compile-css-original-input-map-10693";
    },
  ]) {
    const rows = structuredClone(current.cssApiCases);
    mutate(rows[1]);
    assert.throws(() => loadCompilerCssApiCases(rows, read));
  }
  const primary = JSON.parse(
    read(
      "tests/_fixtures/differential/compiler/v-bind-source-map-10712/source-before-observation.json",
    ),
  );
  assert.equal(primary.identity.source, baseline);
  assert.equal(primary.identity.side, "head");
  assert.equal(primary.call.result.map, undefined);
});
