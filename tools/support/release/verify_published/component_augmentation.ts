// Exact public-package acceptance for #14187 and #14188, including Windows.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { collectOutput, runMain } from "../command_io.ts";
import { isReleaseVersion } from "../release/versions.ts";

const fixtures = fileURLToPath(
  new URL("../../../../tests/_fixtures/differential/typechecker/", import.meta.url),
);

function installInputs(source: string, destination: string): void {
  mkdirSync(destination, { recursive: true });
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    if (entry.isDirectory()) installInputs(join(source, entry.name), join(destination, entry.name));
    else if (entry.name.endsWith(".txt") && !entry.name.endsWith(".tsx.txt"))
      writeFileSync(
        join(destination, entry.name.slice(0, -4)),
        readFileSync(join(source, entry.name)),
      );
  }
}

async function main(): Promise<number> {
  const version = process.argv[2];
  assert.ok(version && isReleaseVersion(version), "an exact published version is required");
  const temporary = mkdtempSync(join(tmpdir(), "vize-public-augmentation-"));
  const receipt: Record<string, unknown> = {
    version,
    platform: process.platform,
    arch: process.arch,
  };
  const evidence = process.env.VIZE_PUBLISHED_AUGMENTATION_EVIDENCE;
  try {
    writeFileSync(join(temporary, "package.json"), '{"private":true,"type":"module"}\n');
    const npmArgs = [
      "install",
      "--no-audit",
      "--no-fund",
      "--registry=https://registry.npmjs.org/",
      `vize@${version}`,
      "vue@3.5.46",
      "typescript@7.1.0-beta",
      "tsrs@7.1.0-beta.tsrs6",
    ];
    const install =
      process.platform === "win32"
        ? await collectOutput(
            process.execPath,
            [join(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"), ...npmArgs],
            { cwd: temporary },
          )
        : await collectOutput("npm", npmArgs, { cwd: temporary });
    assert.equal(install.status, 0, JSON.stringify(install));
    const lock = JSON.parse(readFileSync(join(temporary, "package-lock.json"), "utf8"));
    for (const [location, entry] of Object.entries(lock.packages) as [
      string,
      { version: string; resolved: string },
    ][]) {
      if (!/node_modules\/(?:vize|@vizejs\/[^/]+)$/u.test(location)) continue;
      assert.equal(entry.version, version, location);
      assert.ok(entry.resolved.startsWith("https://registry.npmjs.org/"), location);
    }
    receipt.packages = lock.packages;
    const cli = join(temporary, "node_modules/vize/bin/vize");
    const identity = await collectOutput(process.execPath, [cli, "--version"], { cwd: temporary });
    assert.equal(identity.status, 0, JSON.stringify(identity));
    assert.equal(identity.stdout.trim(), `vize ${version}`);
    const results: unknown[] = [];
    receipt.results = results;
    for (const host of ["typescript", "tsrs"]) {
      const manifest = JSON.parse(
        readFileSync(join(temporary, "node_modules", host, "package.json"), "utf8"),
      );
      const bin =
        typeof manifest.bin === "string"
          ? manifest.bin
          : manifest.bin[host === "tsrs" ? "tsrs" : "tsc"];
      assert.equal(typeof bin, "string");
      const executable = join(temporary, "node_modules", host, bin);
      const prefix = host === "tsrs" ? ["--fast"] : [];
      for (const [fixture, target, from, to, code] of [
        ["installed-wrapper-props-14187", "App.vue", "hydrate-on-idle", "not-a-prop-xyz", "TS2353"],
        [
          "augmented-dynamic-component-14188",
          "src/App.vue",
          "emit('click', $event)",
          "emit('click', 123)",
          "TS2345",
        ],
      ]) {
        const project = join(temporary, host, fixture!);
        installInputs(join(fixtures, fixture!), project);
        const config = join(project, "tsconfig.json");
        const value = JSON.parse(readFileSync(config, "utf8"));
        value.contentMappers = [{ package: "vize", extensions: [".vue"] }];
        writeFileSync(config, JSON.stringify(value));
        const args = [
          ...prefix,
          "--runExternalCode",
          "--noEmit",
          "-p",
          config,
          "--pretty",
          "false",
        ];
        const run = async (phase: string, expected: number) => {
          const output = await collectOutput(process.execPath, [executable, ...args], {
            cwd: project,
          });
          results.push({ host, hostVersion: manifest.version, fixture, phase, ...output });
          assert.equal(output.status, expected, JSON.stringify(output));
          if (expected !== 0) assert.ok(output.stdout.includes(code!), JSON.stringify(output));
          assert.ok(!output.stdout.includes("TS18070"), JSON.stringify(output));
        };
        await run("valid", 0);
        const file = join(project, target!);
        const original = readFileSync(file, "utf8");
        assert.equal(original.split(from!).length, 2);
        writeFileSync(file, original.replace(from!, to!));
        await run("invalid", 2);
        writeFileSync(file, original);
        await run("repaired", 0);
      }
    }
    receipt.status = "success";
    console.log(
      `Verified published ${version}: wrapper props and augmented dynamic listeners with TypeScript and tsrs`,
    );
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
    rmSync(temporary, { recursive: true, force: true });
  }
}

runMain(main);
