// Temporary observation only; this file is never part of the product PR.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { compileFunction } from "node:vm";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const repo = path.resolve(import.meta.dirname, "../../..");
const out = path.resolve(process.env.ORACLE_CAPTURE_DIR);
fs.mkdirSync(out, { recursive: true });
if (process.argv.includes("--verify-source")) {
  const paths = fs
    .readFileSync(path.join(out, "observer-paths.txt"), "utf8")
    .trimEnd()
    .split("\n")
    .sort();
  assert.deepEqual(paths, [
    ".github/workflows/06-native-smoke.yml",
    "tests/tooling/support/vue-parity-oracle-observation.mjs",
  ]);
  process.exit(0);
}
const requireFromTest = createRequire(path.join(repo, "tests/package.json"));
const ts = requireFromTest("typescript");
const { resolveVueTscBinary, resolveTsgoBinary, symlinkVueTypes, omitProgramEvidence } =
  await import(pathToFileURL(path.join(repo, "tests/_helpers/realworld-typecheck.ts")));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fileRecord = (file) => {
  const real = fs.realpathSync(file);
  const bytes = fs.readFileSync(real);
  return { path: file, realpath: real, bytes: bytes.length, sha256: sha(bytes) };
};
function packageRecord(name, resolver) {
  const jsonPath = resolver.resolve(`${name}/package.json`);
  const pkg = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  let entry;
  try {
    entry = resolver.resolve(name);
  } catch {
    entry = null;
  }
  const bins = typeof pkg.bin === "string" ? { [name]: pkg.bin } : (pkg.bin ?? {});
  return {
    name,
    version: pkg.version,
    package: fileRecord(jsonPath),
    entry: entry ? fileRecord(entry) : null,
    bins: Object.fromEntries(
      Object.entries(bins).map(([key, value]) => [
        key,
        fileRecord(path.resolve(path.dirname(jsonPath), value)),
      ]),
    ),
  };
}

// Observe actual child-process loaded packages; no exports, stdout or stderr are patched.
const preload = path.join(out, "observe-loaded-packages.cjs");
fs.writeFileSync(
  preload,
  String.raw`
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const wanted = new Set(['vue-tsc','typescript','vue','@vue/compiler-sfc','@vue/compiler-dom','@vue/language-core','@vue/shared']);
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
process.on('exit', () => {
  try {
    const packages = new Map();
    for (const filename of Object.keys(require.cache)) {
      let dir = path.dirname(filename);
      while (dir !== path.dirname(dir)) {
        const candidate = path.join(dir, 'package.json');
        if (fs.existsSync(candidate)) {
          const bytes = fs.readFileSync(candidate), pkg = JSON.parse(bytes.toString());
          if (pkg.name) {
            if (wanted.has(pkg.name)) {
              const item = packages.get(candidate) || { name:pkg.name, version:pkg.version, packagePath:candidate, packageSha256:sha(bytes), loaded:[] };
              const data = fs.readFileSync(filename);
              item.loaded.push({path:filename,realpath:fs.realpathSync(filename),bytes:data.length,sha256:sha(data)});
              packages.set(candidate,item);
            }
            break;
          }
        }
        dir = path.dirname(dir);
      }
    }
    fs.writeFileSync(process.env.ORACLE_MODULE_RECEIPT, JSON.stringify({argv:process.argv,execPath:process.execPath,versions:process.versions,packages:[...packages.values()]},null,2)+'\n');
  } catch (error) {
    fs.writeFileSync(process.env.ORACLE_MODULE_RECEIPT, JSON.stringify({error:String(error),stack:error.stack},null,2)+'\n');
  }
});
`,
);

const sourceRecords = [];
function definitions(relative, functionNames, returns, injected) {
  const file = path.join(repo, relative);
  const source = fs.readFileSync(file, "utf8");
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const selected = parsed.statements.filter(
    (statement) =>
      ts.isVariableStatement(statement) ||
      (ts.isFunctionDeclaration(statement) && functionNames.includes(statement.name?.text)),
  );
  for (const name of functionNames) {
    assert(
      selected.some(
        (statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === name,
      ),
    );
  }
  const declarations = selected.map((statement) =>
    source.slice(statement.getStart(parsed), statement.end),
  );
  const wrapper = `function fixtureDefinitions() {\n${declarations.join("\n")}\nreturn { ${returns.join(", ")} };\n}`;
  const transpiled = ts.transpileModule(wrapper, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    reportDiagnostics: true,
  });
  assert.deepEqual(transpiled.diagnostics, []);
  sourceRecords.push({
    ...fileRecord(file),
    relative,
    selected: selected.map((statement, index) => ({
      start: statement.getStart(parsed),
      end: statement.end,
      sha256: sha(declarations[index]),
    })),
  });
  return compileFunction(
    `${transpiled.outputText}\nreturn fixtureDefinitions();`,
    Object.keys(injected),
    { filename: `${file}:observer-fixture-definitions` },
  )(...Object.values(injected));
}

const vueTsc = resolveVueTscBinary();
const packages = ["vue-tsc", "typescript", "vue", "@vue/compiler-sfc"].map((name) =>
  packageRecord(name, requireFromTest),
);
const requireFromVueTsc = createRequire(packages[0].package.realpath);
const compilerFromVueTsc = packageRecord("typescript", requireFromVueTsc);
const provenance = {
  sourceProduct: "463bb1ce6fa9ba3354a14314bfbb88d2404db05c",
  diagnosticCheckout: spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: repo,
    encoding: "utf8",
  }).stdout.trim(),
  runtime: { execPath: process.execPath, versions: process.versions },
  selectedBinary: fileRecord(vueTsc),
  selectedShimBytesBase64: fs.readFileSync(vueTsc).toString("base64"),
  override: process.env.VIZE_TEST_VUE_TSC ?? null,
  packages,
  compilerFromVueTsc,
  runtimeVersions: {
    typescript: ts.version,
    vue: requireFromTest("vue").version,
    compilerSfc: requireFromTest("@vue/compiler-sfc").version,
  },
  qualification: false,
};
fs.writeFileSync(path.join(out, "provenance.json"), JSON.stringify(provenance, null, 2) + "\n");

function inputFiles(dir) {
  const result = [];
  function walk(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === "node_modules") continue;
      const file = path.join(current, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile()) {
        const bytes = fs.readFileSync(file);
        result.push({
          path: path.relative(dir, file),
          bytesBase64: bytes.toString("base64"),
          sha256: sha(bytes),
        });
      }
    }
  }
  walk(dir);
  return result;
}
const rows = [];
const productRows = [];
const productBinary = process.env.VIZE_TEST_BIN;
const corsa = productBinary ? resolveTsgoBinary() : null;
const withoutVizeSourceContext = productBinary
  ? (
      await import(
        pathToFileURL(
          path.join(repo, "tools/support/compat/fixtures/typecheck-divergence-input.ts"),
        )
      )
    ).withoutVizeSourceContext
  : null;
if (productBinary) {
  fs.writeFileSync(
    path.join(out, "product-binaries.json"),
    JSON.stringify(
      {
        product: fileRecord(productBinary),
        corsa: fileRecord(corsa),
        sourceReceipt: JSON.parse(
          fs.readFileSync(path.join(repo, "target/ci/vize.differential-build.json"), "utf8"),
        ),
        qualification: false,
      },
      null,
      2,
    ) + "\n",
  );
}
function observeProduct(id, cwd, patterns, expected, compare) {
  if (!productBinary) return;
  const args = [
    "check",
    ...patterns,
    "--tsconfig",
    "tsconfig.json",
    "--format",
    "json",
    "--quiet",
    "--corsa-path",
    corsa,
  ];
  const inputs = inputFiles(cwd);
  const result = spawnSync(productBinary, args, {
    cwd,
    env: { ...process.env, LANG: "C", LC_ALL: "C" },
    timeout: 120_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  const stdout = result.stdout ?? Buffer.alloc(0),
    stderr = result.stderr ?? Buffer.alloc(0);
  const safeId = String(productRows.length).padStart(2, "0");
  fs.writeFileSync(path.join(out, `product-${safeId}.stdout`), stdout);
  fs.writeFileSync(path.join(out, `product-${safeId}.stderr`), stderr);
  const report = JSON.parse(stdout.toString());
  const actual = compare(report);
  const item = {
    id,
    command: productBinary,
    args,
    cwd,
    inputs,
    status: result.status,
    signal: result.signal,
    processError: result.error ? String(result.error) : null,
    stdoutBase64: stdout.toString("base64"),
    stderrBase64: stderr.toString("base64"),
    stdoutSha256: sha(stdout),
    stderrSha256: sha(stderr),
    expectedOriginalProductValue: expected,
    actualOriginalProductValue: actual,
    matchesOriginalProductValue: isDeepStrictEqual(actual, expected),
  };
  productRows.push(item);
  fs.writeFileSync(
    path.join(out, "product-observations.partial.json"),
    JSON.stringify(productRows, null, 2) + "\n",
  );
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert(Number.isInteger(result.status));
}
function observe(
  id,
  cwd,
  expected,
  args = ["--noEmit", "--pretty", "false", "-p", "tsconfig.json"],
) {
  const safeId = String(rows.length).padStart(2, "0");
  const receipt = path.join(out, `${safeId}.loaded-packages.json`);
  const env = {
    ...process.env,
    LANG: "C",
    LC_ALL: "C",
    ORACLE_MODULE_RECEIPT: receipt,
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --require=${preload}`.trim(),
  };
  const inputs = inputFiles(cwd);
  const result = spawnSync(vueTsc, args, {
    cwd,
    env,
    timeout: 120_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  const stdout = result.stdout ?? Buffer.alloc(0),
    stderr = result.stderr ?? Buffer.alloc(0);
  fs.writeFileSync(path.join(out, `${safeId}.stdout`), stdout);
  fs.writeFileSync(path.join(out, `${safeId}.stderr`), stderr);
  const row = {
    id,
    command: vueTsc,
    args,
    cwd,
    status: result.status,
    signal: result.signal,
    processError: result.error
      ? { name: result.error.name, message: result.error.message, code: result.error.code }
      : null,
    inputs,
    expectedOriginalTestValue: expected,
    stdoutBase64: stdout.toString("base64"),
    stderrBase64: stderr.toString("base64"),
    stdoutSha256: sha(stdout),
    stderrSha256: sha(stderr),
    moduleReceipt: receipt,
    vueTypes: fs.existsSync(path.join(cwd, "node_modules/vue/package.json"))
      ? fileRecord(path.join(cwd, "node_modules/vue/package.json"))
      : null,
    nodeOptions: env.NODE_OPTIONS,
  };
  rows.push(row);
  fs.writeFileSync(
    path.join(out, "observations.partial.json"),
    JSON.stringify(rows, null, 2) + "\n",
  );
  assert.equal(row.processError, null);
  assert.equal(result.signal, null);
  assert(Number.isInteger(result.status));
  if (args[0] === "--version") assert.equal(result.status, 0);
  assert(fs.existsSync(receipt));
  const loaded = JSON.parse(fs.readFileSync(receipt, "utf8"));
  assert.equal(loaded.error, undefined);
  assert(loaded.packages.some((pkg) => pkg.name === "typescript"));
}

observe("actual-cli-version", out, null, ["--version"]);
const js = definitions(
  "tests/snapshots/check/javascript-sfc-checkjs-oracle.ts",
  ["writeProject", "expectedReport"],
  ["cases", "writeProject", "expectedReport"],
  { fs, path },
);
assert.equal(js.cases.length, 4);
for (const [index, testCase] of js.cases.entries()) {
  const dir = path.join(out, "workspaces", `check-js-${index}`);
  fs.mkdirSync(dir, { recursive: true });
  js.writeProject(dir, testCase);
  symlinkVueTypes(dir);
  observe(`checkJs: ${testCase.id}`, dir, testCase.vueTscOutput);
  observeProduct(
    `checkJs: ${testCase.id}`,
    dir,
    [],
    js.expectedReport(testCase.diagnostics),
    omitProgramEvidence,
  );
}
const refs = definitions(
  "tests/snapshots/check/template-ref-unwrap-oracle.ts",
  ["createWorkspace", "writeApp", "write", "normalizeVize"],
  ["variants", "explicitLine", "autoLine", "createWorkspace", "writeApp", "normalizeVize"],
  {
    fs,
    path,
    assert,
    testOutputRoot: path.join(out, "workspaces"),
    symlinkVueTypes,
    withoutVizeSourceContext,
  },
);
assert.equal(refs.variants.length, 6);
const explicit = refs.createWorkspace("explicit", false);
const auto = productBinary ? refs.createWorkspace("auto", true) : null;
for (const variant of refs.variants) {
  refs.writeApp(explicit, refs.explicitLine, variant);
  observe(`templateRef: ${variant.name}`, explicit, variant.expected);
  observeProduct(
    `templateRef explicit: ${variant.name}`,
    explicit,
    ["src"],
    variant.expected,
    (report) => refs.normalizeVize({ report }),
  );
  if (auto) {
    refs.writeApp(auto, refs.autoLine, variant);
    observeProduct(`templateRef auto: ${variant.name}`, auto, ["src"], variant.expected, (report) =>
      refs.normalizeVize({ report }),
    );
  }
}
assert.equal(rows.length, 11);
fs.writeFileSync(
  path.join(out, "source-inputs.json"),
  JSON.stringify(sourceRecords, null, 2) + "\n",
);
if (productBinary) {
  assert.equal(productRows.length, 16);
  fs.writeFileSync(
    path.join(out, "product-observations.complete.json"),
    JSON.stringify(productRows, null, 2) + "\n",
  );
}
fs.writeFileSync(
  path.join(out, "observations.complete.json"),
  JSON.stringify(rows, null, 2) + "\n",
);
console.log(
  JSON.stringify({
    collected: rows.length,
    productSource: provenance.sourceProduct,
    diagnosticSource: provenance.diagnosticCheckout,
    qualification: false,
  }),
);
