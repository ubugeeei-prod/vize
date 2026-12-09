import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const publicVersion = process.env.VIZE_PUBLIC_VERSION;

void test(
  "published Vize loads a JavaScript config on Windows",
  { skip: process.platform !== "win32" },
  (t) => {
    assert.match(publicVersion ?? "", /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-windows-js-config-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.writeFileSync(path.join(root, "package.json"), '{"private":true}\n');
    const install = spawnSync(
      `npm install --save-dev --save-exact --no-audit --no-fund vize@${publicVersion}`,
      { cwd: root, encoding: "utf8", shell: true, timeout: 120_000 },
    );
    assert.equal(install.error, undefined);
    assert.equal(install.signal, null);
    assert.equal(install.status, 0, install.stdout + install.stderr);
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(root, "node_modules/vize/package.json"), "utf8"))
        .version,
      publicVersion,
    );
    fs.writeFileSync(
      path.join(root, "probe-lint.config.mjs"),
      'process.env.VIZE_PUBLIC_CONFIG_ENV = "after";\n' +
        'Object.assign(process.env, { VIZE_PUBLIC_CONFIG_ENV: "assigned" });\n' +
        'if (process.env.VIZE_PUBLIC_CONFIG_ENV !== "assigned") throw new Error("environment assignment failed");\n' +
        'export default { vue: { linter: { preset: "incremental", rules: { "vue/sort-keys": "off" } } } };\n',
    );
    fs.writeFileSync(
      path.join(root, "App.vue"),
      '<script setup lang="ts">\nconst label = "probe";\n</script>\n\n<template>\n  <p>{{ label }}</p>\n</template>\n',
    );
    const result = spawnSync(
      process.execPath,
      [
        path.join(root, "node_modules/vize/bin/vize"),
        "lint",
        "-c",
        "probe-lint.config.mjs",
        "-f",
        "stylish",
        "App.vue",
      ],
      {
        cwd: root,
        env: { ...process.env, VIZE_PUBLIC_CONFIG_ENV: "before", VIZE_CONFIG_CACHE: "1" },
        encoding: "utf8",
        timeout: 30_000,
      },
    );
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(result.stderr, "");
    assert.match(result.stdout, /No problems found in 1 file\(s\)/u);
  },
);

void test(
  "published Vize checks the reported project with a declared Windows tsrs install",
  { skip: process.platform !== "win32" },
  (t) => {
    assert.match(publicVersion ?? "", /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-windows-tsrs-14636-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({
        name: "repro",
        private: true,
        type: "module",
        devDependencies: { vize: publicVersion, tsrs: "7.1.0-rc.2" },
      }) + "\n",
    );
    const install = spawnSync("npm install --no-audit --no-fund", {
      cwd: root,
      encoding: "utf8",
      shell: true,
      timeout: 120_000,
    });
    assert.equal(install.error, undefined);
    assert.equal(install.signal, null);
    assert.equal(install.status, 0, install.stdout + install.stderr);
    const platform = process.arch === "arm64" ? "win32-arm64" : "win32-x64";
    assert.ok(fs.statSync(path.join(root, "node_modules/@tsrs", platform, "tsrs.exe")).isFile());
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(root, "node_modules/vize/package.json"), "utf8"))
        .version,
      publicVersion,
    );
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(root, "node_modules/tsrs/package.json"), "utf8"))
        .version,
      "7.1.0-rc.2",
    );
    const compilerOptions = {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      strict: true,
      noEmit: true,
      types: [],
    };
    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      JSON.stringify({
        compilerOptions,
        include: ["src/**/*.ts", "src/**/*.vue"],
      }) + "\n",
    );
    fs.mkdirSync(path.join(root, "src"));
    const source =
      '<script setup lang="ts">\nconst count: number = "nope";\n</script>\n\n<template>\n  <p>{{ count }}</p>\n</template>\n';
    const filename = path.join(root, "src/Counter.vue");
    const env = { ...process.env };
    // Package discovery must supply the engine; no machine-local override may rescue it.
    for (const key of Object.keys(env)) {
      if (["TSRS_PATH", "CORSA_PATH", "TSGO_PATH", "NODE_PATH"].includes(key.toUpperCase()))
        delete env[key];
    }
    for (const broken of [true, false, true]) {
      fs.writeFileSync(filename, broken ? source : source.replace('"nope"', "1"));
      const checked = spawnSync(
        process.execPath,
        [path.join(root, "node_modules/vize/bin/vize"), "check", "--format", "json", "--quiet"],
        {
          cwd: root,
          env,
          encoding: "utf8",
          timeout: 60_000,
        },
      );
      assert.equal(checked.error, undefined);
      assert.equal(checked.signal, null);
      assert.equal(checked.status, broken ? 1 : 0, checked.stdout + checked.stderr);
      assert.equal(checked.stderr, "");
      assert.deepEqual(JSON.parse(checked.stdout), {
        files: [
          {
            file: "src/Counter.vue",
            diagnostics: broken
              ? ["error:2:7 [TS2322] Type 'string' is not assignable to type 'number'."]
              : [],
          },
        ],
        programs: [
          { root: ".", tsconfig: "tsconfig.json", compilerOptions, files: ["src/Counter.vue"] },
        ],
        errorCount: broken ? 1 : 0,
        warningCount: 0,
        fileCount: 1,
      });
    }
  },
);
