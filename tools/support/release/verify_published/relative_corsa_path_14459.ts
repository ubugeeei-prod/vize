// Diagnostic reproduction of #14459 against ordinary public npm packages.
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { collectOutput, runMain, type CollectedOutput } from "../command_io.ts";

type Command = readonly [string, ...string[]];
const VALID =
  '<script setup lang="ts">const message: string = "hello"</script>\n<template>{{ message }}</template>\n';
const INVALID = VALID.replace('"hello"', "123");

export async function verifyRelativeCorsaPath(
  version: string,
  evidence: string,
  bun: Command,
): Promise<void> {
  const temporary = realpathSync.native(mkdtempSync(join(tmpdir(), "vize-corsa-14459-")));
  const results: Array<Record<string, unknown>> = [];
  const receipt: Record<string, unknown> = {
    issue: 14459,
    version,
    host: { platform: process.platform, arch: process.arch, node: process.version },
    results,
  };
  const run = async (label: string, command: Command, args: string[], cwd: string) => {
    const [exe, ...prefix] = command;
    const output = await collectOutput(exe, [...prefix, ...args], { cwd });
    results.push({ label, cwd, command: [exe, ...prefix, ...args], ...output });
    return output;
  };
  try {
    const verifier = await run("verifier checkout", ["git"], ["rev-parse", "HEAD"], process.cwd());
    assert.equal(verifier.status, 0, JSON.stringify(verifier));
    receipt.verifierHead = verifier.stdout.trim();
    const bunVersion = await run("Bun identity", bun, ["--version"], temporary);
    assert.equal(bunVersion.status, 0, JSON.stringify(bunVersion));
    receipt.bun = bunVersion.stdout.trim();
    for (const compiler of ["7.0.2", "7.1.0-beta"]) {
      const project = join(temporary, compiler, "project with spaces");
      mkdirSync(project, { recursive: true });
      writeFileSync(
        join(project, "package.json"),
        JSON.stringify({
          private: true,
          dependencies: { vize: version, vue: "3.5.45", typescript: compiler },
        }),
      );
      writeFileSync(
        join(project, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            strict: true,
            module: "preserve",
            moduleResolution: "bundler",
            target: "ES2022",
            skipLibCheck: true,
          },
          include: ["*.vue"],
        }),
      );
      const install = await run(`${compiler} ordinary Bun install`, bun, ["install"], project);
      assert.equal(install.status, 0, JSON.stringify(install));
      for (const [name, expected] of [
        ["vize", version],
        ["typescript", compiler],
        ["vue", "3.5.45"],
      ]) {
        assert.equal(
          JSON.parse(readFileSync(join(project, "node_modules", name!, "package.json"), "utf8"))
            .version,
          expected,
        );
      }
      const platform = process.platform === "win32" ? "win32" : process.platform;
      const relative = `./node_modules/@typescript/typescript-${platform}-${process.arch}/lib/tsc${process.platform === "win32" ? ".exe" : ""}`;
      const absolute = resolve(project, relative);
      assert.ok(existsSync(absolute), `reported native runtime path is absent: ${absolute}`);
      const native = await run(`${compiler} native identity`, [absolute], ["--version"], project);
      assert.equal(native.status, 0, JSON.stringify(native));
      const cli = join(project, "node_modules", "vize", "bin", "vize");
      const outcomes: Array<{ expected: number; result: CollectedOutput }> = [];
      const check = async (label: string, path: string, expected: number) => {
        const result = await run(
          `${compiler} ${label}`,
          [process.execPath],
          [cli, "check", "--format", "json", "--corsa-path", path],
          project,
        );
        outcomes.push({ expected, result });
      };
      writeFileSync(join(project, "Case000.vue"), VALID);
      await check("1 file relative", relative, 0);
      await check("1 file absolute", absolute, 0);
      for (let i = 1; i < 580; i++)
        writeFileSync(join(project, `Case${String(i).padStart(3, "0")}.vue`), VALID);
      await check("580 files relative", relative, 0);
      await check("580 files absolute", absolute, 0);
      writeFileSync(join(project, "Case000.vue"), INVALID);
      await check("580 files negative control", relative, 1);
      writeFileSync(join(project, "Case000.vue"), VALID);
      await check("580 files repaired", relative, 0);
      // Preserve every command before refusing a failed diagnostic reproduction.
      for (const { expected, result } of outcomes) {
        assert.equal(result.status, expected, JSON.stringify(result));
        const report = JSON.parse(result.stdout);
        assert.equal(report.errorCount, expected);
        if (expected === 1) {
          const codes = report.files.flatMap((file: { diagnostics: string[] }) =>
            file.diagnostics.map((diagnostic) => Number(/\[TS(\d+)\]/u.exec(diagnostic)?.[1])),
          );
          assert.deepEqual(codes, [2322]);
        }
      }
      rmSync(join(temporary, compiler), { recursive: true, force: true, maxRetries: 5 });
    }
    receipt.status = "passed";
  } catch (error) {
    receipt.status = "failed";
    receipt.error = error instanceof Error ? error.stack : String(error);
    throw error;
  } finally {
    mkdirSync(dirname(resolve(evidence)), { recursive: true });
    writeFileSync(resolve(evidence), JSON.stringify(receipt, null, 2) + "\n");
    rmSync(temporary, { recursive: true, force: true, maxRetries: 5 });
  }
}

if (import.meta.main) {
  runMain(async () => {
    const [version, evidence, bun] = process.argv.slice(2);
    assert.ok(
      version && evidence && bun,
      "Usage: relative_corsa_path_14459.ts <version> <receipt> <bun>",
    );
    await verifyRelativeCorsaPath(version, evidence, [bun]);
    return 0;
  });
}
