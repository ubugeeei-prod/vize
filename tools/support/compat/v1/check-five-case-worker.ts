import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { isEntrypoint } from "../../command-runtime.ts";
import { applyCheckEdit, checkProjects, type CheckProject } from "./check-five-case.ts";
import { nativeLibc } from "./native-libc.ts";

export interface CheckCapture {
  node: string;
  bun?: string;
  os: string;
  architecture: string;
  glibc: string | null;
  muslLoader?: string;
  binary: string;
  sha256: string;
  token: string | null;
  projects: CheckProject[];
  /** Runs whose TypeScript server also printed `teardown` while it shut down. */
  teardowns: string[];
}

// The TypeScript API server prints this when its input closes before its `exit`
// request is handled. The two race, so the line cannot be part of a receipt.
const teardown = "error handling method 'exit': EOF\n";

/** The addon that this launcher's own `@vizejs/native` loads. */
function nativeImage(launcher: string, platformPackage: string | undefined) {
  const consumer = createRequire(realpathSync(launcher));
  const entry = consumer.resolve("@vizejs/native");
  const native = consumer(entry) as typeof import("../../../../npm/native/index.js");
  const local = readdirSync(path.dirname(entry)).filter((name) => name.endsWith(".node"));
  assert.equal(local.length, platformPackage ? 0 : 1, "one unambiguous native image");
  const binary = platformPackage
    ? createRequire(entry).resolve(platformPackage)
    : path.join(path.dirname(entry), local[0]!);
  return { binary: realpathSync(binary), token: native.getNativeBuildToken() };
}

async function check(launcher: string, cwd: string) {
  // These select another checker, addon or dependency tree than the project's.
  const env = { ...process.env };
  for (const name of Object.keys(env))
    if (/^(?:CORSA|TSGO|TSRS|VIZE|NAPI_RS)_|^NODE_(?:PATH|OPTIONS)$/u.test(name)) delete env[name];
  const child = spawn(process.execPath, [launcher, "check", "--format", "json"], {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 120_000,
  });
  const [stdout, stderr]: [Buffer[], Buffer[]] = [[], []];
  child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
  child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
  const { status, signal } = await new Promise<{ status: number | null; signal: string | null }>(
    (resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code, closed) => resolve({ status: code, signal: closed }));
    },
  );
  return {
    status,
    signal,
    stdout: Buffer.concat(stdout).toString("utf8"),
    stderr: Buffer.concat(stderr).toString("utf8"),
  };
}

async function observe(
  launcher: string,
  workspace: string,
  expected: CheckProject,
  teardowns: string[],
) {
  const cwd = path.join(workspace, `vue-${expected.vue}`, expected.combination.replace("/", "-"));
  mkdirSync(cwd);
  writeFileSync(path.join(cwd, "tsconfig.json"), JSON.stringify(expected.tsconfig));
  const write = (files: Array<{ file: string; text: string | Buffer }>) => {
    for (const { file, text } of files) {
      mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
      writeFileSync(path.join(cwd, file), text);
    }
  };
  const run = async (files: Array<{ file: string; text: string }>, label: string) => {
    const { status, signal, stdout, stderr } = await check(launcher, cwd);
    assert.equal(signal, null, label + stderr);
    let progress = stderr
      .replaceAll("\r\n", "\n")
      .replace(/(?<= under ).*(?=\.\.\.\n)/u, "<project>");
    if (progress.endsWith(teardown)) {
      teardowns.push(label);
      progress = progress.slice(0, -teardown.length);
    }
    for (const { file, text } of files)
      assert.equal(readFileSync(path.join(cwd, file), "utf8"), text, "check leaves sources alone");
    return { status, progress, report: JSON.parse(stdout) as CheckProject["control"]["report"] };
  };
  const cases: CheckProject["cases"] = [];
  for (const step of expected.cases) {
    if (step.case === "malformed-edit") write(expected.cases[0]!.files);
    if (step.edits) {
      // Edit the bytes on disk, as an editor would, instead of rewriting them.
      write(
        step.files.map(({ file }, index) => ({
          file,
          text: applyCheckEdit(readFileSync(path.join(cwd, file)), step.edits![index]!),
        })),
      );
    } else write(step.files);
    cases.push({ ...step, ...(await run(step.files, step.id)) } as CheckProject["cases"][number]);
  }
  write(expected.control.files);
  const control = {
    ...expected.control,
    ...(await run(expected.control.files, `${expected.combination} control`)),
  } as CheckProject["control"];
  return { ...expected, cases, control };
}

async function main() {
  // argv: <bin/vize> <directory with one installed project per Vue mode> <output> [platform package]
  const [launcher, workspace, output, platformPackage] = process.argv.slice(2);
  assert.ok(launcher && workspace && output);
  const { binary, token } = nativeImage(launcher, platformPackage);
  const teardowns: string[] = [];
  const projects = await Promise.all(
    checkProjects().map((project) => observe(launcher, workspace, project, teardowns)),
  );
  const capture: CheckCapture = {
    node: process.version,
    ...(process.versions.bun ? { bun: process.versions.bun } : {}),
    os: process.platform,
    architecture: process.arch,
    ...nativeLibc(),
    binary,
    sha256: createHash("sha256").update(readFileSync(binary)).digest("hex"),
    token,
    projects,
    teardowns: teardowns.toSorted(),
  };
  writeFileSync(output, JSON.stringify(capture, null, 2), { flag: "wx" });
}

if (isEntrypoint(import.meta.url)) await main();
