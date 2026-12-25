import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

// A private runtime adds 168 units; reserve an explicit budget for its base.
function shortTemporaryDirectory(): string {
  const system = process.env.SystemRoot;
  const candidates = [
    process.env.RUNNER_TEMP,
    os.tmpdir(),
    system ? path.join(system, "Temp") : undefined,
  ];
  for (const base of candidates) {
    if (!base || !path.isAbsolute(base)) continue;
    let directory: string | undefined;
    try {
      directory = fs.mkdtempSync(path.join(base, "vzc-"));
      const physical = fs.realpathSync.native(directory);
      if (physical.length <= 80) return physical;
    } catch {
      // Try another existing temporary base without relaxing the path budget.
    }
    if (directory !== undefined) fs.rmSync(directory, { recursive: true, force: true });
  }
  throw new Error(
    "long-receipt regression needs a writable temp path within 80 UTF-16 units; set RUNNER_TEMP to a short writable base",
  );
}

void test(
  "public Windows checks repair long private-cache build info",
  {
    skip: process.platform !== "win32",
  },
  (t) => {
    const version = process.env.VIZE_PUBLIC_VERSION;
    assert.match(version ?? "", /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u);
    const base = shortTemporaryDirectory();
    t.after(() => fs.rmSync(base, { recursive: true, force: true }));
    const enginePackage = `@typescript/typescript-win32-${process.arch}`;
    const root = path.join(base, "project");
    fs.mkdirSync(root);
    fs.writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({
        private: true,
        type: "module",
        devDependencies: { vize: version, [enginePackage]: "7.0.2", vue: "3.5.47" },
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
    fs.writeFileSync(path.join(root, "tsconfig.json"), fixture("tsconfig.json.txt"));
    const cli = path.join(root, "node_modules/vize/bin/vize");
    const engine = path.join(root, "node_modules", enginePackage, "lib/tsc.exe");
    assert.equal(
      JSON.parse(
        fs.readFileSync(path.join(root, "node_modules", enginePackage, "package.json"), "utf8"),
      ).version,
      "7.0.2",
    );
    assert.ok(fs.statSync(engine).isFile());
    const cacheBase = shortTemporaryDirectory();
    t.after(() => fs.rmSync(cacheBase, { recursive: true, force: true }));
    const cache = cacheBase;
    const reports: { step: string; report: unknown }[] = [];
    const authored = path.join(base, "authored");
    fs.mkdirSync(authored);
    for (const [step, input, errors] of [
      ["cold", "App.clean.vue.txt", 0],
      ["warm", "App.clean.vue.txt", 0],
      ["error", "App.broken.vue.txt", 1],
      ["warm error", "App.broken.vue.txt", 1],
      ["repair", "App.clean.vue.txt", 0],
    ] as const) {
      fs.writeFileSync(path.join(authored, "App.vue"), fixture(input));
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
          assert.ok(path.dirname(path.dirname(filename)).length < 260);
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
