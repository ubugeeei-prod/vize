import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { resolveViteConfigExport } from "../../crates/vize_carton/src/config/loader/vite-runtime.mjs";

import { prepareTypecheckDir } from "../../tools/benchmarks/scripts/compare-tools-typecheck.mjs";
import { generateCorpus, SFC_TEMPLATES } from "../../tools/benchmarks/scripts/generate.mjs";
import {
  CLASS_STYLE_TEMPLATE_INDEX,
  corpusSizeForTypecheck,
  typecheckCorpusFiles,
} from "../../tools/benchmarks/scripts/typecheck-corpus.ts";

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vize-bench-generator-"));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function readVueCorpus(dir) {
  const files = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".vue"))
    .sort();
  return {
    files,
    bodies: files.map((file) => fs.readFileSync(path.join(dir, file), "utf8")),
  };
}

test("benchmark generator writes a diversified unique SFC corpus", () => {
  withTempDir((dir) => {
    const fileCount = SFC_TEMPLATES.length * 2;
    fs.writeFileSync(path.join(dir, "Component9999.vue"), "<template><p>stale</p></template>\n");

    const result = generateCorpus({ fileCount, benchDir: dir, log: () => {} });
    const { files, bodies } = readVueCorpus(dir);

    assert.equal(result.fileCount, fileCount);
    assert.equal(files.length, fileCount);
    assert.equal(files[0], "Component0000.vue");
    assert.equal(files.at(-1), `Component${String(fileCount - 1).padStart(4, "0")}.vue`);
    assert.ok(!files.includes("Component9999.vue"), "stale generated components must be removed");
    assert.equal(new Set(bodies).size, fileCount, "every generated SFC body must be unique");
    assert.ok(bodies.every((body) => !body.includes("__BENCH_ID__")));

    assert.ok(bodies.some((body) => body.includes("<script setup>")));
    assert.ok(
      bodies.some(
        (body) => body.includes("export default {") && body.includes("Options API board"),
      ),
      "corpus must include an Options API SFC",
    );
    assert.ok(
      bodies.some(
        (body) => body.includes('<script setup lang="ts">') && body.includes("type ResourceState"),
      ),
      "corpus must include a TS-heavy SFC",
    );
    assert.ok(
      bodies.some(
        (body) =>
          body.includes("large-template-grid") &&
          (body.match(/class="template-row/g) ?? []).length >= 18,
      ),
      "corpus must include a large-template SFC",
    );
    assert.ok(
      bodies.some(
        (body) =>
          body.includes('<script lang="ts">') &&
          body.includes("export default class ClassBenchComponent"),
      ),
      "corpus must include a class-style SFC",
    );

    for (const requiredFile of [
      "tsconfig.json",
      "eslint.config.mjs",
      "vite.config.mjs",
      "main.ts",
      "index.html",
    ]) {
      assert.ok(fs.existsSync(path.join(dir, requiredFile)), `${requiredFile} must be generated`);
    }

    const tsconfig = JSON.parse(fs.readFileSync(path.join(dir, "tsconfig.json"), "utf8"));
    assert.deepEqual(tsconfig.include, ["./*.vue"]);
    assert.deepEqual(tsconfig.compilerOptions.paths.vue, ["../node_modules/vue"]);

    // Asserted in full rather than probed: the reference ESLint run is only
    // meaningful if it can read the corpus, and it silently cannot unless
    // `parserOptions.parser` is wired for the `lang="ts"` blocks that make up
    // most of it (vue-eslint-parser defaults to espree, which reports the whole
    // file as one `ruleId: null` parse error). See #3410. `ecmaFeatures.jsx`
    // covers the `lang="tsx"` spelling the TypeScript parser rejects on its own.
    const eslintConfig = fs.readFileSync(path.join(dir, "eslint.config.mjs"), "utf8");
    assert.equal(
      eslintConfig,
      `import tsParser from "@typescript-eslint/parser";
import pluginVue from "eslint-plugin-vue";
export default [
  ...pluginVue.configs["flat/recommended"],
  {
    files: ["*.vue"],
    languageOptions: { parserOptions: { parser: tsParser, ecmaFeatures: { jsx: true } } },
    rules: { "vue/multi-word-component-names": "off" },
  },
];
`,
    );

    assert.equal(fs.existsSync(path.join(dir, "vize.config.json")), false);

    const viteEntry = fs.readFileSync(path.join(dir, "main.ts"), "utf8");
    assert.match(viteEntry, /import Component0000 from '\.\/Component0000\.vue'/);
    const lastComponent = `Component${String(fileCount - 1).padStart(4, "0")}`;
    assert.ok(viteEntry.includes(`import ${lastComponent} from './${lastComponent}.vue'`));
    assert.match(viteEntry, /h\(Component0000\)/);

    const indexHtml = fs.readFileSync(path.join(dir, "index.html"), "utf8");
    assert.match(indexHtml, /src="\.\/main\.ts"/);
  });
});

test("bench pins the whole eslint-plugin-vue reference toolchain at exact versions", () => {
  // The generated `eslint.config.mjs` imports `@typescript-eslint/parser`, so
  // the pin and the config have to move together: without the dependency the
  // config fails to load, and without the config the parser is never used and
  // every `lang="ts"` block in the corpus is unreadable (#3410). All four are
  // exact versions so a reference run is reproducible.
  const benchPackage = JSON.parse(
    fs.readFileSync(
      new URL("../../tools/benchmarks/scripts/package.json", import.meta.url),
      "utf8",
    ),
  );
  const referencePins = [
    "@typescript-eslint/parser",
    "eslint",
    "eslint-plugin-vue",
    "vue-eslint-parser",
  ];
  assert.deepEqual(
    Object.fromEntries(referencePins.map((name) => [name, benchPackage.devDependencies[name]])),
    {
      "@typescript-eslint/parser": "8.65.0",
      eslint: "10.4.1",
      "eslint-plugin-vue": "10.9.2",
      "vue-eslint-parser": "10.4.1",
    },
  );
});

test("benchmark generator output is deterministic for the same count", () => {
  withTempDir((firstDir) => {
    withTempDir((secondDir) => {
      const fileCount = SFC_TEMPLATES.length + 3;
      generateCorpus({ fileCount, benchDir: firstDir, log: () => {} });
      generateCorpus({ fileCount, benchDir: secondDir, log: () => {} });

      const firstEntries = fs.readdirSync(firstDir).sort();
      const secondEntries = fs.readdirSync(secondDir).sort();
      assert.deepEqual(firstEntries, secondEntries);

      for (const entry of firstEntries) {
        assert.equal(
          fs.readFileSync(path.join(firstDir, entry), "utf8"),
          fs.readFileSync(path.join(secondDir, entry), "utf8"),
          `${entry} should be deterministic`,
        );
      }
    });
  });
});

test("generated benchmark Vite settings retain the complete native policy through real module loading", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vize-bench-shared-config-"));
  try {
    generateCorpus({ fileCount: 2, benchDir: dir, log: () => {} });
    const { default: exported } = await import(
      pathToFileURL(path.join(dir, "vite.config.mjs")).href
    );
    const native = {
      linter: { preset: "ecosystem", rules: { "vue/prop-name-casing": "off" } },
      typeChecker: {
        jsxTypecheck: false,
        checkProps: true,
        checkTemplateBindings: true,
        checkEmits: true,
      },
    };
    assert.deepEqual(exported, { vue: native });
    const { __vizeProjectRoot: root, ...projected } = await resolveViteConfigExport(
      exported,
      undefined,
      dir,
    );
    assert.equal(root, dir);
    assert.deepEqual(projected, {
      ...native,
      typeChecker: native.typeChecker,
    });
    assert.equal(fs.existsSync(path.join(dir, "vize.config.json")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("timed typecheck directories carry the generated Vue policy and preserve the TypeScript project", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vize-bench-shared-check-"));
  try {
    const inputDir = path.join(dir, "input");
    generateCorpus({ fileCount: 2, benchDir: inputDir, log: () => {} });
    const files = ["Component0000.vue", "Component0001.vue"];
    const output = prepareTypecheckDir({
      inputDir,
      files,
      workRoot: path.join(dir, "work"),
      copySelectedFiles(from, to, members, extra) {
        assert.deepEqual(extra, ["vite.config.mjs"]);
        fs.mkdirSync(to, { recursive: true });
        for (const filename of [...members, ...extra])
          fs.copyFileSync(path.join(from, filename), path.join(to, filename));
      },
    });
    for (const file of [...files, "vite.config.mjs"])
      assert.deepEqual(
        fs.readFileSync(path.join(output, file)),
        fs.readFileSync(path.join(inputDir, file)),
      );
    const tsconfig = JSON.parse(fs.readFileSync(path.join(output, "tsconfig.json"), "utf8"));
    assert.equal(path.resolve(output, tsconfig.extends), path.join(inputDir, "tsconfig.json"));
    // A glob, not a file list (TypeScript 5 turns a 15,000-entry list into one
    // oversized pattern); the directory holds exactly the selected SFCs.
    assert.deepEqual(tsconfig.include, ["./*.vue"]);
    assert.deepEqual(
      fs
        .readdirSync(output)
        .filter((name) => name.endsWith(".vue"))
        .sort(),
      files,
    );
    assert.deepEqual(tsconfig.vueCompilerOptions, {
      strictTemplates: true,
      dataAttributes: ["data-*"],
    });
    const { default: source } = await import(
      pathToFileURL(path.join(output, "vite.config.mjs")).href
    );
    const configured = await resolveViteConfigExport(source, undefined, output);
    assert.equal(configured.typeChecker.checkTemplateBindings, true);
    assert.equal(configured.linter.preset, "ecosystem");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the type-check corpus keeps every template except the undecorated class", () => {
  assert.ok(SFC_TEMPLATES[CLASS_STYLE_TEMPLATE_INDEX]?.includes("export default class "));
  assert.equal(
    SFC_TEMPLATES.filter((template) => template.includes("export default class ")).length,
    1,
  );
  const files = Array.from(
    { length: SFC_TEMPLATES.length * 3 },
    (_, index) => `Component${String(index).padStart(4, "0")}.vue`,
  );
  const selected = typecheckCorpusFiles(files, files.length);
  assert.equal(selected.length, (SFC_TEMPLATES.length - 1) * 3);
  for (const file of selected)
    assert.notEqual(Number(file.slice(9, 13)) % SFC_TEMPLATES.length, CLASS_STYLE_TEMPLATE_INDEX);
  assert.deepEqual(typecheckCorpusFiles(files, 4), files.slice(0, 4));
  for (const count of [9, 10, 500, 15_000]) {
    const size = corpusSizeForTypecheck(count);
    const corpus = Array.from(
      { length: size },
      (_, index) => `Component${String(index).padStart(4, "0")}.vue`,
    );
    assert.equal(typecheckCorpusFiles(corpus).length, count);
    assert.equal(typecheckCorpusFiles(corpus.slice(0, -1)).length, count - 1);
  }
});
