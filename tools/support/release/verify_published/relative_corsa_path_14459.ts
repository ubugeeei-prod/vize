// Diagnostic reproduction of #14459 against ordinary public npm packages.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, toNamespacedPath } from "node:path";
import { runMain, type CollectedOutput } from "../command_io.ts";
import { reportedNode } from "./reported_node_14459.ts";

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
    // These serial observations need no inherited runner stdin or async pipe
    // sockets, which can fail with ENOTCONN before Windows reaches Vize.
    // Bun rejects the namespace in an ordinary install directory. Only the
    // deliberately over-MAX_PATH launcher control needs this spelling.
    const spawnCwd = cwd.length > 260 ? toNamespacedPath(cwd) : cwd;
    const child = spawnSync(exe, [...prefix, ...args], {
      cwd: spawnCwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 120_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    const output: CollectedOutput = {
      status: child.status ?? -1,
      stdout: child.stdout ?? "",
      stderr: child.error?.stack ?? child.stderr ?? "",
    };
    results.push({ label, cwd, spawnCwd, command: [exe, ...prefix, ...args], ...output });
    return output;
  };
  try {
    const verifier = await run("verifier checkout", ["git"], ["rev-parse", "HEAD"], process.cwd());
    assert.equal(verifier.status, 0, JSON.stringify(verifier));
    receipt.verifierHead = verifier.stdout.trim();
    const bunVersion = await run("Bun identity", bun, ["--version"], temporary);
    assert.equal(bunVersion.status, 0, JSON.stringify(bunVersion));
    receipt.bun = bunVersion.stdout.trim();
    assert.equal(process.platform, "win32");
    const node = await reportedNode(join(temporary, "reported-node"));
    const nodeIdentity = await run(
      "reported Node identity",
      [node.executable],
      ["--version"],
      temporary,
    );
    assert.equal(nodeIdentity.status, 0, JSON.stringify(nodeIdentity));
    assert.equal(nodeIdentity.stdout.trim(), node.version);
    receipt.cliNode = node;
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
      const outcomes: Array<{ expected: number; result: CollectedOutput }> = [];
      const check = async (label: string, path: string, expected: number, cwd = project) => {
        const cli = join(cwd, "node_modules", "vize", "bin", "vize");
        const result = await run(
          `${compiler} ${label}`,
          [node.executable],
          [cli, "check", "--format", "json", "--corsa-path", path],
          cwd,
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
      const junction = join(temporary, `${compiler} junction`);
      symlinkSync(project, junction, "junction");
      try {
        await check("580 files junction relative", relative, 0, junction);
        await check("580 files junction absolute", resolve(junction, relative), 0, junction);
      } finally {
        unlinkSync(junction);
      }
      const longParent = join(temporary, compiler, ...Array(14).fill("nested-project-directory"));
      mkdirSync(longParent, { recursive: true });
      const longProject = join(longParent, "project with spaces");
      renameSync(project, longProject);
      assert.ok(longProject.length > 260, `long path control is too short: ${longProject}`);
      receipt[`${compiler} longProject`] = longProject;
      await check("580 files long path relative", relative, 0, longProject);
      await check("580 files long path absolute", resolve(longProject, relative), 0, longProject);
      writeFileSync(join(longProject, "Case000.vue"), INVALID);
      await check("580 files long path negative control", relative, 1, longProject);
      writeFileSync(join(longProject, "Case000.vue"), VALID);
      await check("580 files long path repaired", relative, 0, longProject);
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
