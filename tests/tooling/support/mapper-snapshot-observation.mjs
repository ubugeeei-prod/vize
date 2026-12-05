import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { serialize, deserialize } from "node:v8";

const root = fs.realpathSync(process.cwd());
const source = "463bb1ce6fa9ba3354a14314bfbb88d2404db05c";
const self = "tests/tooling/support/mapper-snapshot-observation.mjs";
const output = path.resolve(process.env.MAPPER_CAPTURE_DIR ?? "/tmp/mapper-snapshot-observation");
fs.mkdirSync(output, { recursive: true });
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const save = (name, value) =>
  fs.writeFileSync(path.join(output, name), `${JSON.stringify(value, null, 2)}\n`);
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const image = (filename) => {
  const real = fs.realpathSync(filename);
  const bytes = fs.readFileSync(real);
  return { path: filename, realPath: real, bytes: bytes.length, sha256: sha(bytes) };
};

if (process.argv.includes("--verify-source")) {
  const changed = git("diff", "--name-only", source, "HEAD").split("\n").filter(Boolean).sort();
  assert.deepEqual(changed, [".github/workflows/06-native-smoke.yml", self].sort());
  const files = [
    "tests/snapshots/check/typecheck-errors.ts",
    "tests/snapshots/check/vue2-elm.ts",
    "tests/_helpers/apps.ts",
    "tests/_helpers/vize-check.ts",
    "tests/_helpers/realworld-typecheck.ts",
    "pnpm-lock.yaml",
  ].map((file) => {
    const expected = execFileSync("git", ["show", `${source}:${file}`], {
      cwd: root,
      maxBuffer: 8 * 1024 * 1024,
    });
    const actual = fs.readFileSync(path.join(root, file));
    assert.deepEqual(actual, expected, file);
    return { file, bytes: actual.length, sha256: sha(actual) };
  });
  save("source-binding.json", {
    source,
    observer: git("rev-parse", "HEAD"),
    changed,
    files,
    qualificationCredit: false,
  });
  console.log(JSON.stringify({ source, observerPaths: changed, verifiedFiles: files.length }));
  process.exit(0);
}

const testsRequire = createRequire(path.join(root, "tests/package.json"));
const packageImage = (specifier, entrySpecifier = specifier) => {
  const packagePath = testsRequire.resolve(`${specifier}/package.json`);
  const entry = testsRequire.resolve(entrySpecifier);
  const metadata = JSON.parse(fs.readFileSync(packagePath, "utf8"));
  return {
    specifier,
    entrySpecifier,
    name: metadata.name,
    version: metadata.version,
    package: image(packagePath),
    entry: image(entry),
  };
};
const packages = ["typescript", "vue", "@vue/compiler-sfc"].map((name) => packageImage(name));
packages.push(packageImage("vue-sfc-compiler-2-6", "vue-sfc-compiler-2-6/build"));
const ts = testsRequire("typescript");
const vue = testsRequire("vue");
// Use the pinned compiler build directly; its package entry checks an unrelated runtime Vue version.
const vue2 = testsRequire("vue-sfc-compiler-2-6/build");
assert.equal(ts.version, "6.0.3");
assert.equal(packages.find((row) => row.specifier === "vue-sfc-compiler-2-6").version, "2.6.14");
const { resolveTsgoBinary, omitProgramEvidence } = await import("../../_helpers/realworld-typecheck.ts");
const { stringifyDiagnosticSnapshot } = await import("../../_helpers/vize-check.ts");
const { typecheckErrorsApp, CORSA_BIN, VIZE_BIN } = await import("../../_helpers/apps.ts");
const corsa = resolveTsgoBinary();
const binary = path.resolve(process.env.VIZE_TEST_BIN);
assert.equal(fs.realpathSync(VIZE_BIN), fs.realpathSync(binary), "the original snapshot uses this build");
const receipt = JSON.parse(fs.readFileSync(`${binary}.differential-build.json`, "utf8"));
assert.equal(receipt.sourceRevision, git("rev-parse", "HEAD"));
assert.equal(receipt.recipe, "cargo build --profile ci -p vize --features legacy");
assert.equal(receipt.binarySha256, image(binary).sha256);
const version = spawnSync(corsa, ["--version"], { encoding: "utf8" });
save("corsa-version.json", version);
assert.equal(version.status, 0);
assert.equal(version.stdout, "Version 7.0.2\n");
const snapshotVersion = spawnSync(CORSA_BIN, ["--version"], { encoding: "utf8" });
save("snapshot-corsa-version.json", snapshotVersion);
assert.equal(snapshotVersion.status, 0);
assert.equal(snapshotVersion.stdout, "Version 7.0.2\n");
save("runtime.json", {
  source,
  observer: git("rev-parse", "HEAD"),
  node: { version: process.version, execPath: process.execPath, versions: process.versions },
  binary: image(binary),
  receipt,
  corsa: image(corsa),
  snapshotCorsa: image(CORSA_BIN),
  packages,
  workspaceVueVersion: vue.version,
  qualificationCredit: false,
});

function captureModule(file, marker, variable, captureName) {
  const filename = path.join(root, file);
  const original = fs.readFileSync(filename, "utf8");
  assert.equal(original.split(marker).length, 2, "one unmodified observation boundary");
  assert.equal(original.includes("__vizeSnapshotWrite"), false);
  const temporary = path.join(path.dirname(filename), `.mapper-observe-${path.basename(file)}`);
  assert.equal(fs.existsSync(temporary), false);
  const captured = path.join(output, captureName);
  const injection = `    __vizeSnapshotWrite(${JSON.stringify(captured)}, JSON.stringify(${variable}, null, 2) + "\\n");\n`;
  const observed =
    'import { writeFileSync as __vizeSnapshotWrite } from "node:fs";\n' +
    original.replace(marker, `${injection}${marker}`);
  fs.writeFileSync(temporary, observed);
  save(`${captureName}.observer.json`, {
    file,
    originalSha256: sha(original),
    observerSha256: sha(observed),
    marker,
    variable,
    semantics: "one write before the existing assertion; all original inputs, calls and assertions retained",
    qualificationCredit: false,
  });
  let result;
  try {
    result = spawnSync(process.execPath, ["--test", temporary], {
      cwd: root,
      env: { ...process.env, LANG: "C", LC_ALL: "C" },
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
    fs.writeFileSync(path.join(output, `${captureName}.tap.txt`), result.stdout ?? "");
    fs.writeFileSync(path.join(output, `${captureName}.stderr.txt`), result.stderr ?? "");
    save(`${captureName}.process.json`, {
      command: process.execPath,
      argv: ["--test", temporary],
      cwd: root,
      status: result.status,
      signal: result.signal,
      error: result.error?.message ?? null,
    });
  } finally {
    fs.unlinkSync(temporary);
    assert.equal(fs.readFileSync(filename, "utf8"), original, "the original module remains exact");
  }
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 1, "the original stale reference must still fail");
  assert.ok(fs.existsSync(captured), "the actual object before its assertion is required");
  return JSON.parse(fs.readFileSync(captured, "utf8"));
}

const typecheck = captureModule(
  "tests/snapshots/check/typecheck-errors.ts",
  '    console.log(`fileCount=${parsed.fileCount}, errorCount=${parsed.errorCount}`);',
  "parsed",
  "typecheck-errors.raw.json",
);
assert.deepEqual([typecheck.fileCount, typecheck.errorCount, typecheck.warningCount], [18, 26, 0]);
const diagnosticReceipt = JSON.stringify(typecheck.files.map(({ file, diagnostics }) => ({ file, diagnostics })));
assert.equal(sha(diagnosticReceipt), "59e7c9049f49090938dd79091b1ee74381dcfc4c96136ecfaa7b67121d51b03b");
fs.writeFileSync(path.join(output, "typecheck-errors.snapshot.txt"), stringifyDiagnosticSnapshot(typecheck, typecheckErrorsApp.check.cwd));
save("typecheck-errors.receipt.json", {
  fileCount: typecheck.fileCount,
  errorCount: typecheck.errorCount,
  warningCount: typecheck.warningCount,
  diagnosticSha256: sha(diagnosticReceipt),
  inputs: typecheck.files.map(({ file }) => image(path.join(typecheckErrorsApp.check.cwd, file))),
  qualificationCredit: false,
});

const legacy = captureModule(
  "tests/snapshots/check/vue2-elm.ts",
  '      const second = runVizeCheck(fixture.workspaceDir, corsaPath, ["src/**/*.vue"]);',
  "first",
  "vue2-elm.raw.json",
);
assert.equal(legacy.status, 1);
assert.equal(legacy.stderr, "");
assert.deepEqual([legacy.report.fileCount, legacy.report.errorCount, legacy.report.warningCount], [61, 392, 0]);
fs.writeFileSync(path.join(output, "vue2-elm.snapshot.txt"), `${JSON.stringify(omitProgramEvidence(legacy.report), null, 2)}\n`);

const shop = fs.readFileSync(path.join(root, "tests/_fixtures/_git/vue2-elm/src/page/shop/shop.vue"), "utf8");
const adjacent = shop.match(/<svg\b[^>]*version="1\.1"class=[^>]*>/u);
assert.ok(adjacent, "the original adjacent quoted attribute must be retained");
const validTemplate = `${adjacent[0]}</svg>`;
const invalidTemplate = '<div v-if="(">invalid</div>';
const valid = vue2.compile(validTemplate, { outputSourceRange: true });
const invalid = vue2.compile(invalidTemplate, { outputSourceRange: true });
const validGraph = path.join(output, "vue2-valid-compiler-result.v8");
const invalidGraph = path.join(output, "vue2-invalid-compiler-result.v8");
for (const [filename, result] of [[validGraph, valid], [invalidGraph, invalid]]) {
  const bytes = serialize(result);
  assert.deepEqual(deserialize(bytes), result, "the complete cyclic compiler result must survive");
  fs.writeFileSync(filename, bytes);
}
save("vue2-parse-controls.json", {
  packages: packages.filter((row) => row.specifier === "vue-sfc-compiler-2-6"),
  shop: image(path.join(root, "tests/_fixtures/_git/vue2-elm/src/page/shop/shop.vue")),
  validTemplate,
  validErrors: valid.errors,
  validCompleteGraph: image(validGraph),
  invalidTemplate,
  invalidErrors: invalid.errors,
  invalidCompleteGraph: image(invalidGraph),
  graphEncoding: "node:v8.serialize; complete results including circular AST; deserialize deep equality checked",
  qualificationCredit: false,
});
assert.deepEqual(valid.errors, []);
assert.ok(invalid.errors.length > 0, "the compiler must reject an invalid expression");

const typeSource = 'import type { ComponentPublicInstance } from "vue";\ndeclare const component: ComponentPublicInstance;\ncomponent.$emit("change");\nvoid component.$refs.any;\nvoid component.$nextTick(() => {});\ncomponent.$missing;\n';
const typeFile = path.join(output, "public-instance-control.ts");
fs.writeFileSync(typeFile, typeSource);
const vuePackage = packages.find((row) => row.specifier === "vue").package.realPath;
const vueMetadata = JSON.parse(fs.readFileSync(vuePackage, "utf8"));
const typesPath = path.resolve(path.dirname(vuePackage), vueMetadata.types);
const program = ts.createProgram([typeFile], {
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  types: [],
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  paths: { vue: [typesPath] },
});
const diagnostics = ts.getPreEmitDiagnostics(program).map((row) => ({
  code: row.code,
  category: row.category,
  message: ts.flattenDiagnosticMessageText(row.messageText, "\n"),
  file: row.file?.fileName ?? null,
  start: row.start ?? null,
  length: row.length ?? null,
}));
save("public-instance-control.json", { source: typeSource, sourceSha256: sha(typeSource), types: image(typesPath), diagnostics, packages, qualificationCredit: false });
assert.equal(diagnostics.length, 1);
assert.equal(diagnostics[0].code, 2339);
assert.equal(diagnostics[0].start, typeSource.indexOf("$missing"));
assert.equal(diagnostics[0].length, "$missing".length);

save("summary.json", {
  source,
  observer: git("rev-parse", "HEAD"),
  typecheckErrors: { files: 18, errors: 26, diagnosticSha256: sha(diagnosticReceipt) },
  vue2Elm: { files: 61, errors: 392 },
  independentControls: { legacyCompiler: "2.6.14", validAdjacentAttributeAccepted: true, invalidExpressionRejected: true, publicBuiltinsAcceptedAndUnknownRejected: true },
  originalAssertionsRetained: true,
  sourceModulesUnchanged: true,
  qualificationCredit: false,
});
console.log(JSON.stringify({ source, capturedTypecheckFiles: 18, capturedLegacyFiles: 61, independentControls: "pass", qualificationCredit: false }));
