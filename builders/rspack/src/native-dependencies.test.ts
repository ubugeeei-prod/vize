import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { rspack, type Stats } from "@rspack/core";
import { watchCompilerInputs } from "./loader/compiler-inputs.ts";
import { VizePlugin } from "./plugin/index.ts";
import { packageLoaderAliases } from "./test/helpers.ts";

function project(t: TestContext, source: string) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-rspack-inputs-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = (name: string) => path.join(root, name);
  const write = (name: string, content: string) => fs.writeFileSync(file(name), content);
  fs.mkdirSync(file("src"));
  write("src/App.vue", source);

  async function build() {
    const compiler = rspack({
      context: root,
      mode: "development",
      devtool: false,
      // Exercise the plugin's process cache even across fresh compilers.
      cache: false,
      entry: "./src/App.vue",
      output: { path: file("dist") },
      externals: { vue: "vue" },
      resolveLoader: { alias: packageLoaderAliases },
      module: { rules: [{ test: /\.vue$/, loader: "@vizejs/rspack-plugin/loader" }] },
      plugins: [new VizePlugin()],
    });
    const stats = await new Promise<Stats>((resolve, reject) => {
      compiler.run((error, result) => {
        compiler.close((closeError) => {
          if (error || closeError) reject(error ?? closeError);
          else if (result) resolve(result);
          else reject(new Error("Missing compilation"));
        });
      });
    });
    assert.equal(stats.hasErrors(), false, stats.toString({ all: false, errors: true }));
    const { fileDependencies, missingDependencies, modules } = stats.compilation;
    const app = [...modules].find(
      (mod) => "resource" in mod && mod.resource === file("src/App.vue"),
    );
    return {
      code: app?.originalSource()?.source().toString() ?? "",
      files: new Set(fileDependencies),
      missing: new Set(missingDependencies),
    };
  }
  return { file, write, build };
}

void test("a stale project revision still registers known files and missing inputs", async (t) => {
  const { file, write } = project(t, "<template><div/></template>");
  write("src/props.ts", "export interface Props {}");
  const files: string[] = [];
  const missing: string[] = [];
  const loader = {
    fs,
    resourcePath: file("src/App.vue"),
    addDependency: (path: string) => files.push(path),
    addMissingDependency: (path: string) => missing.push(path),
  };
  const inputs = {
    dependencies: [file("src/props.ts"), file("src/tsconfig.json")],
    typeProject: { root: file("."), revision: "0" },
  };
  await assert.rejects(watchCompilerInputs(loader as never, inputs), /TypeScript project changed/);
  assert.deepEqual(files, [file("src/props.ts")]);
  assert.deepEqual(missing, [file("src/tsconfig.json")]);
});

void test("a nested Pug include invalidates unchanged SFC source across builds", async (t) => {
  const { file, write, build } = project(
    t,
    '<template lang="pug">\ninclude header.pug\n</template>',
  );
  write("src/header.pug", "header\n  include title.txt\n");
  write("src/title.txt", "First title");
  const first = await build();
  assert.match(first.code, /First title/);
  assert.ok(first.files.has(file("src/header.pug")));
  assert.ok(first.files.has(file("src/title.txt")));

  write("src/title.txt", "Second title");
  const second = await build();
  assert.match(second.code, /Second title/);
  assert.doesNotMatch(second.code, /First title/);
  assert.ok(second.files.has(file("src/title.txt")));
});

void test("imported props watch types, inherited configs and missing nearer projects", async (t) => {
  const { file, write, build } = project(
    t,
    `<script setup lang="ts">
import type { Props } from "./props";
defineProps<Props>();
</script>
<template><p>{{ title }}</p></template>`,
  );
  write("tsconfig.json", JSON.stringify({ extends: "./base.json" }));
  write("base.json", JSON.stringify({ compilerOptions: { strict: true } }));
  write("src/props.ts", "export interface Props { title: string }");
  const first = await build();
  assert.match(first.code, /title:\s*\{\s*type: String,\s*required: true/);
  assert.ok(first.files.has(file("src/props.ts")));
  assert.ok(first.files.has(file("tsconfig.json")));
  assert.ok(first.files.has(file("base.json")));
  assert.ok(first.missing.has(file("src/tsconfig.json")));

  write("src/props.ts", "export interface Props { title?: number }");
  const second = await build();
  assert.match(second.code, /title:\s*\{\s*type: Number,\s*required: false/);
  assert.ok(second.files.has(file("base.json")));

  write("src/tsconfig.json", "{}");
  const nearer = await build();
  assert.ok(nearer.files.has(file("src/tsconfig.json")));
  assert.ok(!nearer.missing.has(file("src/tsconfig.json")));
  assert.ok(!nearer.files.has(file("base.json")));
});
