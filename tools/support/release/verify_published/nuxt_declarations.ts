// Prepared Nuxt 4.6.4 acceptance for #14192 and #14194, using only public product packages.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { collectOutput, runMain } from "../command_io.ts";
import { isReleaseVersion } from "../release/versions.ts";

const fixture = fileURLToPath(
  new URL(
    "../../../../tests/_fixtures/differential/typechecker/prepared-nuxt-declarations-14192-14194/",
    import.meta.url,
  ),
);
function installInputs(source: string, destination: string): void {
  mkdirSync(destination, { recursive: true });
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    if (entry.isDirectory()) installInputs(join(source, entry.name), join(destination, entry.name));
    else if (entry.name.endsWith(".txt"))
      writeFileSync(
        join(destination, entry.name.slice(0, -4)),
        readFileSync(join(source, entry.name)),
      );
  }
}

async function main(): Promise<number> {
  const version = process.argv[2];
  assert.ok(version && isReleaseVersion(version), "an exact public version is required");
  const project = mkdtempSync(join(tmpdir(), "vize-public-nuxt-declarations-"));
  const evidence = process.env.VIZE_PUBLISHED_NUXT_DECLARATIONS_EVIDENCE;
  const results: unknown[] = [];
  const receipt: Record<string, unknown> = { version, platform: process.platform, results };
  try {
    installInputs(fixture, project);
    const manifestFile = join(project, "package.json");
    const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
    manifest.devDependencies.vize = version;
    manifest.devDependencies["typescript-native"] = "npm:typescript@7.0.2";
    writeFileSync(manifestFile, JSON.stringify(manifest));
    const npmArgs = [
      "install",
      "--no-audit",
      "--no-fund",
      "--registry=https://registry.npmjs.org/",
    ];
    const install =
      process.platform === "win32"
        ? await collectOutput(
            process.execPath,
            [join(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"), ...npmArgs],
            { cwd: project },
          )
        : await collectOutput("npm", npmArgs, { cwd: project });
    assert.equal(install.status, 0, JSON.stringify(install));
    const lock = JSON.parse(readFileSync(join(project, "package-lock.json"), "utf8"));
    receipt.packages = lock.packages;
    for (const [name, expected] of Object.entries({
      nuxt: "4.6.4",
      vue: "3.5.41",
      typescript: "5.9.3",
      vize: version,
    })) {
      assert.equal(lock.packages[`node_modules/${name}`].version, expected);
      assert.ok(
        lock.packages[`node_modules/${name}`].resolved.startsWith("https://registry.npmjs.org/"),
      );
    }
    const command = async (name: string, args: string[]) => {
      const output = await collectOutput(process.execPath, args, { cwd: project });
      results.push({ name, ...output });
      return output;
    };
    const cli = join(project, "node_modules/vize/bin/vize");
    const identity = await command("published CLI identity", [cli, "--version"]);
    assert.equal(identity.status, 0);
    assert.equal(identity.stdout.trim(), `vize ${version}`);
    const prepare = await command("nuxt prepare", [
      join(project, "node_modules/nuxt/bin/nuxt.mjs"),
      "prepare",
    ]);
    assert.equal(prepare.status, 0, JSON.stringify(prepare));
    const baseline = await command("vue-tsc baseline", [
      join(project, "node_modules/vue-tsc/bin/vue-tsc.js"),
      "-b",
      "--noEmit",
    ]);
    assert.equal(baseline.status, 0, JSON.stringify(baseline));
    const check = async (phase: string, expected: [string, number][]) => {
      const output = await command(phase, [
        cli,
        "check",
        "--format",
        "json",
        "--corsa-path",
        join(project, "node_modules/typescript-native/bin/tsc"),
      ]);
      assert.equal(output.status, expected.length === 0 ? 0 : 1, JSON.stringify(output));
      const report = JSON.parse(output.stdout);
      const diagnostics = report.files.flatMap((file: { file: string; diagnostics: string[] }) =>
        file.diagnostics.map((diagnostic) => [
          file.file,
          Number(/\[TS(\d+)\]/u.exec(diagnostic)![1]),
        ]),
      );
      assert.deepEqual(diagnostics, expected);
      assert.equal(report.errorCount, expected.length);
      assert.equal(report.warningCount, 0);
    };
    await check("valid", []);
    for (const [file, before, after] of [
      ["nuxt.config.ts", "path: '/extra'", "path: 123"],
      ["app/composables/useRequest.ts", "$fetch<{ id: string }>", "$fetch<{ id: number }>"],
    ]) {
      const target = join(project, file!);
      const original = readFileSync(target, "utf8");
      assert.equal(original.split(before!).length, 2);
      writeFileSync(target, original.replace(before!, after!));
      await check(`invalid ${file}`, [[file!, 2322]]);
      writeFileSync(target, original);
      await check(`repaired ${file}`, []);
    }
    receipt.status = "success";
    console.log(`Verified published ${version}: prepared Nuxt config callbacks and generic $fetch`);
    return 0;
  } catch (error) {
    receipt.status = "failed";
    receipt.error = String(error);
    throw error;
  } finally {
    if (evidence) {
      mkdirSync(dirname(evidence), { recursive: true });
      writeFileSync(evidence, JSON.stringify(receipt, null, 2) + "\n");
    }
    rmSync(project, { recursive: true, force: true });
  }
}
runMain(main);
