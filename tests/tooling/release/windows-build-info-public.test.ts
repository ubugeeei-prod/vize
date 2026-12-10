import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

void test(
  "public Windows checks repair long private-cache build info",
  {
    skip: process.platform !== "win32",
  },
  (t) => {
    const version = process.env.VIZE_PUBLIC_VERSION;
    assert.match(version ?? "", /^\d+\.\d+\.\d+$/u);
    const base = fs.realpathSync.native(
      fs.mkdtempSync(path.join(os.tmpdir(), "vize-long-cache-14459-")),
    );
    t.after(() => fs.rmSync(base, { recursive: true, force: true }));
    const root = path.join(base, "project");
    fs.mkdirSync(root);
    fs.writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({
        private: true,
        type: "module",
        devDependencies: { vize: version, tsrs: "7.1.0-rc.2", vue: "3.5.47" },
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
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(root, "node_modules/vize/package.json"), "utf8"))
        .version,
      version,
    );
    const fixture = (name: string) =>
      fs.readFileSync(
        new URL(
          `../../_fixtures/differential/typechecker/windows-long-build-info-14459/${name}`,
          import.meta.url,
        ),
      );
    for (const [destination, input] of [
      ["tsconfig.json", "tsconfig.json.txt"],
      ["node_modules/reporter-child/package.json", "child-package.json.txt"],
      ["node_modules/reporter-child/Child.vue", "Child.vue.txt"],
    ]) {
      const filename = path.join(root, destination!);
      fs.mkdirSync(path.dirname(filename), { recursive: true });
      fs.writeFileSync(filename, fixture(input!));
    }
    const cli = path.join(root, "node_modules/vize/bin/vize");
    const engine = path.join(root, "node_modules/@tsrs", `win32-${process.arch}`, "tsrs.exe");
    assert.ok(fs.statSync(engine).isFile());
    const cache = path.join(base, "AppData/Local/vize-reporter-long-cache-directory");
    const reports: { step: string; report: unknown }[] = [];
    fs.mkdirSync(path.join(root, "src"));
    for (const [step, input, errors] of [
      ["cold", "App.clean.vue.txt", 0],
      ["warm", "App.clean.vue.txt", 0],
      ["error", "App.broken.vue.txt", 1],
      ["warm error", "App.broken.vue.txt", 1],
      ["repair", "App.clean.vue.txt", 0],
    ] as const) {
      fs.writeFileSync(path.join(root, "src/App.vue"), fixture(input));
      const run = spawnSync(
        process.execPath,
        [cli, "check", "--corsa-path", engine, "--format", "json"],
        {
          cwd: root,
          env: { ...process.env, VIZE_CANON_CACHE_ROOT: cache },
          encoding: "utf8",
          timeout: 30_000,
        },
      );
      assert.equal(run.error, undefined);
      assert.equal(run.signal, null);
      assert.equal(run.status, errors, `${step}: ${run.stdout}\n${run.stderr}`);
      const report = JSON.parse(run.stdout);
      assert.equal(report.errorCount, errors);
      if (step.startsWith("warm")) assert.deepEqual(report, reports.at(-1)?.report);
      if (step === "repair") assert.deepEqual(report, reports[0]?.report);
      reports.push({ step, report });
    }
    const directories = [cache],
      receipts: string[] = [];
    while (directories.length) {
      for (const entry of fs.readdirSync(directories.pop()!, { withFileTypes: true })) {
        const filename = path.join(entry.parentPath, entry.name);
        if (entry.isDirectory()) directories.push(filename);
        else if (entry.name.endsWith(".receipt.tsbuildinfo")) {
          assert.ok(filename.length > 260);
          assert.ok(filename.split(path.sep).includes("private-batch-v1"));
          assert.equal(typeof JSON.parse(fs.readFileSync(filename, "utf8")).key, "string");
          receipts.push(filename);
        }
      }
    }
    assert.ok(receipts.length > 0);
    t.diagnostic(
      JSON.stringify({
        version,
        platform: process.platform,
        architecture: process.arch,
        reports,
        receipts,
      }),
    );
  },
);
