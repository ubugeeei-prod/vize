import { shellLauncher, windowsLauncher } from "../../tools/support/process-launcher.ts";
import { readToolingProgram } from "./support/program-path.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  hoistNuxtI18nPackages,
  installPnpmDependencies,
  patchNuxtConfig,
} from "../_helpers/apps.ts";
import { patchPnpmMinimumReleaseAgeExclude } from "../_helpers/pnpm-fixture-config.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function readRepoFile(...segments: string[]): string {
  return fs.readFileSync(path.join(root, ...segments), "utf8");
}

test("app e2e Playwright config keeps CI runs guarded and debuggable", () => {
  const config = readRepoFile("tests", "app", "playwright.config.ts");

  assert.match(config, /forbidOnly:\s*!!process\.env\.CI/);
  assert.match(config, /retries:\s*process\.env\.CI \? 2 : 0/);
  assert.match(
    config,
    /reporter:\s*process\.env\.CI \? \[\["list"\], \["html", \{ open: "never" \}\]\] : "list"/,
  );
  assert.match(config, /screenshot:\s*"only-on-failure"/);
  assert.match(config, /trace:\s*process\.env\.CI \? "off" : "retain-on-failure"/);
  assert.match(config, /video:\s*process\.env\.CI \? "off" : "retain-on-failure"/);
});

test("external fixture installs use the guarded helper", () => {
  const apps = readRepoFile("tests", "_helpers", "apps.ts");
  const pnpmConfig = readRepoFile("tests", "_helpers", "pnpm-fixture-config.ts");
  assert.doesNotMatch(apps, /execSync\("npx -y pnpm@10 install\b/);
  assert.match(apps, /patchPnpmAgeExclude/);
  assert.match(apps, /@rolldown\/binding-\*/);
  assert.match(pnpmConfig, /minimumReleaseAgeExclude/);
});

test("misskey fixture install uses the cold-cache app readiness budget", () => {
  const apps = readRepoFile("tests", "_helpers", "apps.ts");
  assert.match(
    apps,
    /installPnpmDependencies\(misskeyDir,\s*\{[\s\S]*?ignoreScripts:\s*true,[\s\S]*?timeout:\s*900_000,/,
  );
});

test("fixture pnpm workspace patch adds one release-age exclude", () => {
  const tempRoot = fs.mkdtempSync(path.join(root, ".fixture-pnpm-config-"));
  const workspacePath = path.join(tempRoot, "pnpm-workspace.yaml");
  try {
    fs.writeFileSync(
      workspacePath,
      "packages: []\nminimumReleaseAge: 10080\nminimumReleaseAgeExclude:\n  - 'rollup'\n",
    );
    patchPnpmMinimumReleaseAgeExclude(workspacePath, "@rolldown/binding-*");
    patchPnpmMinimumReleaseAgeExclude(workspacePath, "@rolldown/binding-*");

    const source = fs.readFileSync(workspacePath, "utf8");
    assert.match(source, /minimumReleaseAgeExclude:\n  - '@rolldown\/binding-\*'\n  - 'rollup'/);
    assert.equal(source.match(/@rolldown\/binding-\*/g)?.length, 1);
  } finally {
    fs.rmSync(tempRoot, { force: true, recursive: true });
  }
});

test("Vue Fes resolves Vue runtimes and vue-i18n from its own install", () => {
  checkNuxtI18nPackages("vue-i18n@10.0.8_vue@3.6.0-alpha.2");
});

test("Frontend PHP Conference resolves vue-i18n beside its own Intlify packages", () => {
  checkNuxtI18nPackages("vue-i18n@11.3.0_vue@3.6.0-beta.10_typescript@5.9.3_");
});

function checkNuxtI18nPackages(install: string): void {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vize-fixture-vue-runtime-"));
  const nodeModulesDir = path.join(tempRoot, "node_modules");
  const vueVersion = "3.6.0-beta.10";
  const runtimeNames = ["reactivity", "runtime-core", "runtime-dom", "shared"];

  try {
    const vueDir = path.join(nodeModulesDir, "vue");
    fs.mkdirSync(vueDir, { recursive: true });
    fs.writeFileSync(path.join(vueDir, "package.json"), JSON.stringify({ version: vueVersion }));

    for (const name of runtimeNames) {
      const packageDir = path.join(
        nodeModulesDir,
        ".pnpm",
        `@vue+${name}@${vueVersion}`,
        "node_modules",
        "@vue",
        name,
      );
      fs.mkdirSync(packageDir, { recursive: true });
      fs.writeFileSync(
        path.join(packageDir, "package.json"),
        JSON.stringify({ version: vueVersion }),
      );
    }

    const staleDir = path.join(nodeModulesDir, ".pnpm", "@vue+runtime-dom@3.5.35");
    fs.mkdirSync(staleDir, { recursive: true });
    const runtimeDomLink = path.join(nodeModulesDir, "@vue", "runtime-dom");
    fs.mkdirSync(path.dirname(runtimeDomLink), { recursive: true });
    fs.symlinkSync(staleDir, runtimeDomLink, process.platform === "win32" ? "junction" : "dir");

    const i18n = path.join(nodeModulesDir, ".pnpm", install, "node_modules", "vue-i18n");
    fs.mkdirSync(i18n, { recursive: true });
    hoistNuxtI18nPackages(nodeModulesDir);
    assert.equal(fs.realpathSync(path.join(nodeModulesDir, "vue-i18n")), fs.realpathSync(i18n));

    for (const name of runtimeNames) {
      const installed = JSON.parse(
        fs.readFileSync(path.join(nodeModulesDir, "@vue", name, "package.json"), "utf8"),
      );
      assert.equal(installed.version, vueVersion);
    }
  } finally {
    fs.rmSync(tempRoot, { force: true, recursive: true });
  }
}

test("fixture install child cannot discover or mutate the parent Git repository", () => {
  const tempRoot = fs.mkdtempSync(path.join(root, ".fixture-install-safety-"));
  const fixtureDir = path.join(tempRoot, "fixture");
  const binDir = path.join(tempRoot, "bin");
  const probeScript = path.join(tempRoot, "probe.cjs");
  const probeOutput = path.join(tempRoot, "probe.json");

  try {
    fs.mkdirSync(fixtureDir);
    fs.mkdirSync(binDir);
    writeInstallProbe(probeScript);
    writeNpxShim(binDir, probeScript);

    const before = snapshotParentGitState();
    installPnpmDependencies(fixtureDir, {
      env: {
        ...process.env,
        FIXTURE_INSTALL_PROBE: probeOutput,
        GIT_CEILING_DIRECTORIES: root,
        HUSKY: "1",
        PATH: `${binDir}${path.delimiter}${process.env.PATH ?? ""}`,
        SKIP_INSTALL_SIMPLE_GIT_HOOKS: "0",
      },
      timeout: 10_000,
    });

    assert.deepEqual(snapshotParentGitState(), before);
    const probe = JSON.parse(fs.readFileSync(probeOutput, "utf8"));
    assert.deepEqual(probe.argv, [
      "-y",
      "pnpm@10",
      "install",
      "--no-frozen-lockfile",
      "--prefer-offline",
    ]);
    assert.equal(probe.env.GIT_CEILING_DIRECTORIES, tempRoot);
    assert.equal(probe.env.HUSKY, "0");
    assert.equal(probe.env.SKIP_INSTALL_SIMPLE_GIT_HOOKS, "1");
    assert.notEqual(probe.gitStatus, 0);
    assert.notEqual(probe.gitTopLevel, root);
  } finally {
    fs.rmSync(tempRoot, { force: true, recursive: true });
  }
});

function snapshotParentGitState() {
  const gitCommonDir = execFileSync(
    "git",
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    {
      cwd: root,
      encoding: "utf8",
    },
  ).trim();
  const hooksDir = path.join(gitCommonDir, "hooks");
  return {
    config: fs.readFileSync(path.join(gitCommonDir, "config")),
    hooks: fs.existsSync(hooksDir)
      ? fs
          .readdirSync(hooksDir)
          .sort()
          .map((name) => [name, fs.readFileSync(path.join(hooksDir, name))])
      : [],
  };
}

function writeInstallProbe(probeScript: string): void {
  fs.writeFileSync(probeScript, readToolingProgram("process/observe-playwright-install.cjs"));
}

function writeNpxShim(binDir: string, probeScript: string): void {
  if (process.platform === "win32") {
    fs.writeFileSync(
      path.join(binDir, "npx.cmd"),
      windowsLauncher([process.execPath, probeScript]),
    );
    return;
  }

  const shim = path.join(binDir, "npx");
  fs.writeFileSync(shim, shellLauncher("exec", { COMMAND: [process.execPath, probeScript] }));
  fs.chmodSync(shim, 0o755);
}

test("a Nuxt visual reference removes an existing Vize module only from the reference", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-nuxt-reference-"));
  try {
    const filename = path.join(directory, "nuxt.config.ts");
    for (const quote of ["'", '"']) {
      for (const enableVize of [false, true]) {
        const modules = [`"@nuxt/fonts"`, `"motion-v/nuxt"`, `${quote}@vizejs/nuxt${quote}`];
        const config = `export default defineNuxtConfig({\n  modules: [\n    ${modules.join(",\n    ")},\n  ],\n});\n`;
        fs.writeFileSync(filename, config);
        patchNuxtConfig(filename, { enableVize, removeModules: ["@nuxt/fonts"] });
        const actual = fs.readFileSync(filename, "utf8");
        assert.equal(actual.includes("@nuxt/fonts"), false);
        assert.ok(actual.includes("motion-v/nuxt"));
        assert.equal(actual.split("@vizejs/nuxt").length - 1, enableVize ? 1 : 0);
      }
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
