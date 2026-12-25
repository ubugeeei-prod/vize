import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  adaptPriorNuxtHostContext,
  buildPriorVite,
  preparePriorNuxtHostContext,
  priorNuxtConstructor,
  priorNuxtSource,
} from "../../.x/support/compat/nuxt/prior-host-context.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const fixture = path.join(
  root,
  "tests/_fixtures/differential/config/vue-config-8371/prior-nuxt-host-context",
);
const original = fs.readFileSync(path.join(fixture, "original-constructor.ts.fixture"));
const sha = (body: string | Buffer) => createHash("sha256").update(body).digest("hex");
const before =
  "      vize({ ...compilerOptions, nuxtPageMeta: true, ssrModuleIdRoot: nuxt.options.srcDir }),";
const after =
  '      vize({ ...compilerOptions, nuxtPageMeta: true, ssrModuleIdRoot: nuxt.options.srcDir }, {}, "nuxt"),';

void test("only the whole pinned historical Nuxt constructor receives its private host context", () => {
  const adapted = adaptPriorNuxtHostContext(original, priorNuxtSource);
  assert.equal(original.length, 24345);
  assert.equal(sha(original), "858c488fef903831fa4dcf19c1a534f71dbfc0a75b5e6ef2b7474a49913eee44");
  assert.equal(original.toString().split(before).length, 2);
  assert.deepEqual(adapted, Buffer.from(original.toString().replace(before, after)));
  assert.deepEqual(Buffer.from(adapted.toString().replace(after, before)), original);
  assert.throws(() => adaptPriorNuxtHostContext(original, "f".repeat(40)));
  assert.throws(() => adaptPriorNuxtHostContext(original.toString(), priorNuxtSource));
  for (const changed of [
    Buffer.concat([original, Buffer.from("\n")]),
    original.subarray(1),
    Buffer.from(original.toString().replace("usesVizeCompiler", "usesFakeCompiler")),
    adapted,
  ])
    assert.throws(() => adaptPriorNuxtHostContext(changed, priorNuxtSource));
});

void test("the actual source preparation retains both complete bodies and its explicit adapted identity", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-prior-host-context-"));
  try {
    const source = path.join(directory, "source");
    const artifacts = path.join(directory, "artifacts");
    const target = path.join(source, priorNuxtConstructor);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.mkdirSync(artifacts);
    fs.writeFileSync(target, original);
    preparePriorNuxtHostContext(source, priorNuxtSource, artifacts);
    const adapted = fs.readFileSync(target);
    assert.deepEqual(
      fs.readFileSync(path.join(artifacts, "prior-nuxt-host-context.before.ts")),
      original,
    );
    assert.deepEqual(
      fs.readFileSync(path.join(artifacts, "prior-nuxt-host-context.after.ts")),
      adapted,
    );
    const receipt = JSON.parse(
      fs.readFileSync(path.join(artifacts, "prior-nuxt-host-context.json"), "utf8"),
    );
    assert.deepEqual(receipt.before, { bytes: original.length, sha256: sha(original) });
    assert.deepEqual(receipt.after, { bytes: adapted.length, sha256: sha(adapted) });
    assert.equal(receipt.source, priorNuxtSource);
    assert.equal(receipt.path, priorNuxtConstructor);
    assert.equal(receipt.originalAlgorithmWholeInverse, true);
    assert.equal(
      receipt.credit,
      "historical adapter compatibility only; no current production or consumer acceptance",
    );
    assert.throws(() => preparePriorNuxtHostContext(source, priorNuxtSource, artifacts));
    assert.deepEqual(fs.readFileSync(target), adapted);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

void test("linked, executable and directory source substitutions are refused without adaptation", () => {
  for (const kind of ["link", "executable", "directory"]) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-prior-host-refusal-"));
    try {
      const source = path.join(directory, "source");
      const artifacts = path.join(directory, "artifacts");
      const target = path.join(source, priorNuxtConstructor);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.mkdirSync(artifacts);
      if (kind === "directory") fs.mkdirSync(target);
      else if (kind === "link") {
        const actual = path.join(directory, "actual.ts");
        fs.writeFileSync(actual, original);
        fs.symlinkSync(actual, target);
      } else fs.writeFileSync(target, original, { mode: 0o755 });
      assert.throws(() => preparePriorNuxtHostContext(source, priorNuxtSource, artifacts), kind);
      assert.deepEqual(fs.readdirSync(artifacts), []);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  }
});

void test("a failed historical Vite build removes only its borrowed dependency link", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-prior-vite-build-"));
  const current = path.join(directory, "current");
  const prior = path.join(directory, "prior");
  const packageDirectory = path.join(prior, "npm/builder/vite");
  const modules = path.join(packageDirectory, "node_modules");
  const manifest = '{"name":"@vizejs/vite-plugin","version":"0.432.0"}\n';
  try {
    fs.mkdirSync(path.join(current, "builders/vite/node_modules"), { recursive: true });
    fs.mkdirSync(packageDirectory, { recursive: true });
    fs.writeFileSync(path.join(packageDirectory, "package.json"), manifest);
    let calls = 0;
    const failure = new Error("controlled build failure; no runtime acceptance credit");
    const failed = (command: string, args: string[], cwd: string) => {
      calls++;
      assert.equal(command, "vp");
      assert.deepEqual(args, ["pack"]);
      assert.equal(cwd, packageDirectory);
      assert(fs.lstatSync(modules).isSymbolicLink());
      throw failure;
    };
    assert.throws(
      () => buildPriorVite(current, prior, priorNuxtSource, directory, failed),
      (error) => error === failure,
    );
    assert.equal(calls, 1);
    assert.equal(fs.existsSync(modules), false);
    assert.equal(fs.readFileSync(path.join(packageDirectory, "package.json"), "utf8"), manifest);
    fs.mkdirSync(modules);
    fs.writeFileSync(path.join(modules, "owned.txt"), "retained");
    assert.throws(() => buildPriorVite(current, prior, priorNuxtSource, directory, failed));
    assert.equal(calls, 1);
    assert.equal(fs.readFileSync(path.join(modules, "owned.txt"), "utf8"), "retained");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

void test("the original driver, prefetch algorithm and complete failed prior log remain literal", () => {
  const prior = fs.readFileSync(path.join(fixture, "original-driver.mjs.fixture"));
  assert.equal(prior.length, 9227);
  assert.equal(sha(prior), "179937ba6f225bf4ad1d9b8c8b1f46d46c9fa2a45c339602e9533ca6256045ad");
  const imported = 'import { preparePriorNuxtHostContext } from "./prior-host-context.mjs";\n';
  const importAnchor =
    'import { assertPrefetchManifest, observePrefetchManifest } from "./prefetch-manifest-observe.mjs";\n';
  const call = "preparePriorNuxtHostContext(priorRoot, prior, artifacts);\n";
  const callAnchor = 'execFileSync("tar", ["-xf", priorArchive, "-C", priorRoot]);\n';
  assert.equal(prior.toString().split(importAnchor).length, 2);
  assert.equal(prior.toString().split(callAnchor).length, 2);
  let expected = prior
    .toString()
    .replace(importAnchor, importAnchor + imported)
    .replace(callAnchor, callAnchor + call);
  // The predecessor retains both original algorithms and their source closure.
  const sourceClosure = [
    [
      'import { preparePriorNuxtHostContext } from "./prior-host-context.mjs";\n',
      'import { buildPriorVite, preparePriorNuxtHostContext } from "./prior-host-context.mjs";\n',
    ],
    [
      '["archive", "--format=tar", `--output=${priorArchive}`, prior, "npm/framework/nuxt"],',
      '[\n    "archive",\n    "--format=tar",\n    `--output=${priorArchive}`,\n    prior,\n    "npm/framework/nuxt",\n    "npm/builder/vite",\n    "npm/builder/shared",\n    "npm/cli/src/types",\n  ],',
    ],
    [
      "const versions = {};\n",
      "const priorVitePackage = buildPriorVite(root, priorRoot, prior, artifacts, run);\n\nconst versions = {};\n",
    ],
    [
      '      ["vite-plugin", candidateVite],\n',
      '      ["vite-plugin", arm === "prior" ? path.join(priorVitePackage, "dist") : candidateVite],\n',
    ],
    [
      '      dist: packageHashes(path.join(priorPackage, "dist")),\n',
      '      dist: packageHashes(path.join(priorPackage, "dist")),\n      viteTree: git("rev-parse", `${prior}:npm/builder/vite`),\n      viteDist: packageHashes(path.join(priorVitePackage, "dist")),\n',
    ],
    // The live driver reads its own checkout by the role folders.
    [
      '"tools/support/compat/nuxt/fixtures/nuxt-prefetch-manifest"',
      '".x/support/compat/nuxt/fixtures/nuxt-prefetch-manifest"',
    ],
    ['"npm/framework/nuxt/node_modules"', '"builders/nuxt/node_modules"'],
    ['"npm/framework/nuxt/dist"', '"builders/nuxt/dist"'],
    ['"npm/builder/vite/dist"', '"builders/vite/dist"'],
  ];
  for (const [before, after] of sourceClosure) {
    assert.equal(expected.split(before).length, 2);
    expected = expected.replace(before, after);
  }
  assert.deepEqual(
    fs.readFileSync(path.join(root, ".x/support/compat/nuxt/prefetch-manifest-build.mjs")),
    Buffer.from(expected),
  );
  const failure = fs.readFileSync(path.join(fixture, "original-prior-generate.log.fixture"));
  assert.equal(failure.length, 225);
  assert.equal(sha(failure), "2b806a68e888bc885ec73c3e6254d2744921a715e422809210c4e985236ef9a2");
  assert.match(failure.toString(), /Nuxt build error: TypeError: vue: unknown option script/);
});
