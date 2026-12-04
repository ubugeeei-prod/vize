import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { buildPackageRegistry } from "../../tools/support/lib/package-registry.ts";
import { sourceImports } from "../../tools/support/lib/source-imports.ts";
import { sourceLibraryNames } from "../../tools/support/lib/packages.ts";

const root = path.resolve(import.meta.dirname, "../..");
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

void test("every implemented source package builds named units without leaking development code", () => {
  const directories = readdirSync(path.join(root, "npm/lib"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  assert.deepEqual(directories, [...sourceLibraryNames]);
  for (const name of sourceLibraryNames) {
    const directory = path.join(root, "npm/lib", name);
    const manifest = JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8"));
    const bundle = buildPackageRegistry(directory);
    assert.equal(bundle.manifest.items.length, Object.keys(manifest.exports).length);
    for (const item of bundle.manifest.items) {
      for (const file of item.files) {
        assert.doesNotMatch(file.path, /\.(?:play|art|test|types)\./);
        assert.equal(file.sha256, digest(readFileSync(path.join(directory, "src", file.path))));
      }
      const examples = item.examples;
      if (examples.length > 0) {
        assert.equal(
          examples.length,
          3,
          `${name}/${item.name}: copy the example with its Art and play`,
        );
        assert.ok(examples.some((file) => file.path.endsWith(".play.ts")));
        assert.ok(examples.some((file) => file.path.endsWith(".art.vue")));
      }
    }
  }
});

function fixture(
  files: Record<string, string>,
  exports: Record<string, string> = { "./alpha": "./src/alpha.ts" },
) {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-lib-registry-"));
  writeFileSync(
    path.join(directory, "package.json"),
    JSON.stringify({
      name: "@vizejs/lib-example",
      version: "1.0.0",
      description: "Fixture source package",
      exports,
      peerDependencies: { vue: "^3.5.0" },
      vize: { lib: { kind: "composable", defaultTargetDirectory: "src/composables/example" } },
    }),
  );
  for (const [file, body] of Object.entries(files)) {
    const target = path.join(directory, "src", file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, body);
  }
  return directory;
}

void test("real source packages include exact owned files, docs, examples and required peers", () => {
  for (const name of ["button", "events"]) {
    const directory = path.join(root, "npm/lib", name);
    const bundle = buildPackageRegistry(directory);
    assert.equal(bundle.manifest.package.name, `@vizejs/lib-${name}`);
    assert.equal(bundle.manifest.items.length, 1);
    const item = bundle.manifest.items[0]!;
    assert.deepEqual(item.dependencies, [{ name: "vue", range: "^3.5.0", kind: "peer" }]);
    assert.equal(item.examples.length, 3);
    assert.ok(item.examples.some((example) => example.path.endsWith(".art.vue")));
    assert.ok(item.examples.some((example) => example.path.endsWith(".play.ts")));
    for (const file of [...item.files, ...item.examples]) {
      const original = readFileSync(path.join(directory, "src", file.path));
      assert.deepEqual(bundle.files.get(file.path), original);
      assert.equal(file.sha256, digest(original));
      assert.equal(file.size, original.length);
      assert.doesNotMatch(file.path, /\.test\.|\.types\./);
    }
    assert.deepEqual(buildPackageRegistry(directory).manifest, bundle.manifest);
  }
});

void test("only the selected export's source closure is needed in a consumer", async () => {
  const bundle = buildPackageRegistry(path.join(root, "npm/lib/events"));
  const item = bundle.manifest.items[0]!;
  const directory = mkdtempSync(path.join(tmpdir(), "vize-lib-consumer-"));
  try {
    writeFileSync(path.join(directory, "package.json"), '{"type":"module"}');
    mkdirSync(path.join(directory, "node_modules"));
    const require = createRequire(import.meta.url);
    symlinkSync(
      path.dirname(require.resolve("vue/package.json")),
      path.join(directory, "node_modules/vue"),
      "junction",
    );
    for (const file of item.files) {
      const destination = path.join(directory, file.path);
      mkdirSync(path.dirname(destination), { recursive: true });
      writeFileSync(destination, bundle.files.get(file.path)!);
    }
    const { useEventListener } = await import(pathToFileURL(path.join(directory, item.entry)).href);
    const target = new EventTarget();
    let count = 0;
    const stop = useEventListener(target, "change", () => count++);
    target.dispatchEvent(new Event("change"));
    stop();
    target.dispatchEvent(new Event("change"));
    assert.equal(count, 1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

void test("exported dependencies are separate source units with a transitive closure", () => {
  const directory = fixture(
    {
      "alpha.ts": '/** Alpha. */\nexport { beta } from "./beta.ts";\n',
      "beta.ts": '/** Beta. */\nexport { gamma as beta } from "./gamma.ts";\n',
      "gamma.ts": "/** Gamma. */\nexport const gamma = 1;\n",
      "unused.ts": 'throw new Error("must not ship");\n',
    },
    { "./alpha": "./src/alpha.ts", "./beta": "./src/beta.ts", "./gamma": "./src/gamma.ts" },
  );
  try {
    const bundle = buildPackageRegistry(directory);
    assert.deepEqual(
      bundle.manifest.items.map((item) => [item.name, item.registryDependencies]),
      [
        ["alpha", ["beta", "gamma"]],
        ["beta", ["gamma"]],
        ["gamma", []],
      ],
    );
    assert.deepEqual([...bundle.files.keys()].sort(), ["alpha.ts", "beta.ts", "gamma.ts"]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

void test("parser-based references include types and dynamic imports without matching strings", () => {
  assert.deepEqual(
    sourceImports(
      "entry.ts",
      `
    const text = 'import("not-a-module")';
    // export * from "not-a-module-either";
    import type { A } from "./a.ts";
    export { B } from "./b.ts";
    type C = import("./c.ts").C;
    const D = () => import("./d.ts");
  `,
    ),
    ["./a.ts", "./b.ts", "./c.ts", "./d.ts"],
  );
  assert.throws(
    () => sourceImports("entry.ts", "export const load = (name: string) => import(name);"),
    /literal path/,
  );
});

void test("examples declare optional source units without bloating the runtime closure", () => {
  const directory = fixture(
    {
      "alpha.ts": "/** Alpha. */\nexport const alpha = 1;",
      "alpha-example.vue":
        '<!-- Alpha example. -->\n<script setup lang="ts">import { beta } from "./beta.ts";</script>\n<template><output>{{ beta }}</output></template>',
      "beta.ts": '/** Beta. */\nexport { gamma as beta } from "./gamma.ts";',
      "gamma.ts": "/** Gamma. */\nexport const gamma = 2;",
    },
    { "./alpha": "./src/alpha.ts", "./beta": "./src/beta.ts", "./gamma": "./src/gamma.ts" },
  );
  try {
    const bundle = buildPackageRegistry(directory);
    const alpha = bundle.manifest.items.find((item) => item.name === "alpha")!;
    assert.equal(bundle.manifest.schemaVersion, 2);
    assert.deepEqual(alpha.registryDependencies, []);
    assert.deepEqual(alpha.exampleDependencies, ["beta", "gamma"]);
    assert.deepEqual(
      alpha.files.map((file) => file.path),
      ["alpha.ts"],
    );
    assert.deepEqual(
      alpha.examples.map((file) => file.path),
      ["alpha-example.vue"],
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

void test("default source entries are explicit and validated before distribution", () => {
  const directory = fixture({ "alpha.ts": "/** Alpha. */\nexport const alpha = 1;" });
  try {
    const file = path.join(directory, "package.json");
    const manifest = JSON.parse(readFileSync(file, "utf8"));
    manifest.vize.lib.defaultItem = "alpha";
    writeFileSync(file, JSON.stringify(manifest));
    assert.equal(buildPackageRegistry(directory).manifest.defaultItem, "alpha");
    assert.equal(buildPackageRegistry(directory).manifest.schemaVersion, 2);
    manifest.vize.lib.defaultItem = "unknown";
    writeFileSync(file, JSON.stringify(manifest));
    assert.throws(() => buildPackageRegistry(directory), /defaultItem must name/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

void test("unsafe or unresolved source graphs fail before any archive is written", () => {
  const cases: [Record<string, string>, Record<string, string> | undefined, RegExp][] = [
    [
      { "alpha.ts": '/** Alpha. */\nexport * from "../outside.ts";' },
      undefined,
      /relative source path/,
    ],
    [
      { "alpha.ts": '/** Alpha. */\nimport "undeclared-package";' },
      undefined,
      /undeclared dependency/,
    ],
    [
      { "alpha.ts": '/** Alpha. */\nimport "@vizejs/lib-focus/use-focus-trap";' },
      undefined,
      /installer rewriting/,
    ],
    [
      {
        "alpha.ts": '/** Alpha. */\nimport "./alpha.play.ts";',
        "alpha.play.ts": "/** Interaction. */\nexport const play = () => {};",
      },
      undefined,
      /runtime sources cannot import tests, plays, or examples/,
    ],
    [
      {
        "alpha.ts": '/** Alpha. */\nimport "./alpha.art.vue";',
        "alpha.art.vue": "<!-- Gallery. --><art />",
      },
      undefined,
      /runtime sources cannot import tests, plays, or examples/,
    ],
    [{ "alpha.ts": "export const alpha = 1;" }, undefined, /source summary/],
    [
      {
        "alpha.ts": '/** Alpha. */\nexport * from "./beta.ts";',
        "beta.ts": '/** Beta. */\nexport * from "./alpha.ts";',
      },
      { "./alpha": "./src/alpha.ts", "./beta": "./src/beta.ts" },
      /cyclic/i,
    ],
  ];
  for (const [files, exports, error] of cases) {
    const directory = fixture(files, exports);
    try {
      assert.throws(() => buildPackageRegistry(directory), error);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

void test("source symlinks cannot introduce files outside the package", () => {
  const directory = fixture({ "alpha.ts": "/** Alpha. */\nexport const alpha = 1;" });
  const outside = mkdtempSync(path.join(tmpdir(), "vize-lib-outside-"));
  try {
    const file = path.join(directory, "src/alpha.ts");
    writeFileSync(path.join(outside, "secret.ts"), "/** Outside. */\nexport const secret = 1;");
    rmSync(file);
    symlinkSync(path.join(outside, "secret.ts"), file);
    assert.throws(() => buildPackageRegistry(directory), /symlinks/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

void test("CommonJS entries and references cannot bypass source closure validation", () => {
  for (const [file, source] of [
    ["entry.cjs", 'module.exports = require("./helper.cjs");'],
    ["entry.cts", 'export = require("dependency");'],
    ["entry.ts", 'import helper = require("./helper.ts");'],
    ["entry.js", 'const helper = require("dependency");'],
  ]) {
    assert.throws(() => sourceImports(file!, source!), /CommonJS/);
  }
  const directory = fixture(
    { "alpha.cjs": '/** Alpha. */\nmodule.exports = require("./helper.cjs");' },
    { "./alpha": "./src/alpha.cjs" },
  );
  try {
    assert.throws(() => buildPackageRegistry(directory), /CommonJS/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

void test("optional Art and play files must use only their owned source and example closure", () => {
  const directory = fixture({
    "alpha.ts": "/** Alpha value. */\nexport const alpha = 1;\n",
    "alpha-example.vue":
      '<!-- Alpha example. -->\n<script setup>\nimport { alpha } from "./alpha.ts";\n</script>\n<template><output>{{ alpha }}</output></template>',
    "alpha.art.vue":
      '<!-- Alpha gallery. -->\n<script setup>\nimport Example from "./alpha-example.vue";\nimport { play } from "./alpha.play.ts";\n</script>\n<art><variant :play="play"><Example /></variant></art>',
    "alpha.play.ts":
      '/** Alpha interaction. */\nimport { unowned } from "./unowned.ts";\nexport const play = () => unowned;\n',
    "unowned.ts": "/** Not part of this unit. */\nexport const unowned = 0;",
  });
  try {
    assert.throws(
      () => buildPackageRegistry(directory),
      /example references source outside its unit/,
    );
    writeFileSync(
      path.join(directory, "src/alpha.play.ts"),
      "/** Alpha interaction. */\nexport const play = () => {};\n",
    );
    const bundle = buildPackageRegistry(directory);
    assert.deepEqual(
      bundle.manifest.items[0]!.examples.map((file) => file.path),
      ["alpha-example.vue", "alpha.art.vue", "alpha.play.ts"],
    );
    assert.equal(bundle.files.has("unowned.ts"), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
