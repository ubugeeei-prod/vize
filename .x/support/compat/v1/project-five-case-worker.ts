import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { applyCheckEdit, type CheckEdit } from "./check-five-case.ts";
import { nativeLibc } from "./native-libc.ts";
import type { ProjectCapture } from "./project-five-case-receipts.ts";

/** The addon that this launcher's own `@vizejs/native` loads. */
export function nativeImage(launcher: string, platformPackage: string | undefined) {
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

/** Runs one command of the host runtime and keeps its complete output. */
export async function runProjectCommand(
  args: string[],
  cwd: string,
  extra: Readonly<Record<string, string>> = {},
) {
  // These select another checker, addon or dependency tree than the project's.
  const env = { ...process.env };
  for (const name of Object.keys(env))
    if (/^(?:CORSA|TSGO|TSRS|VIZE|NAPI_RS)_|^NODE_(?:PATH|OPTIONS)$/u.test(name)) delete env[name];
  // Tools that start `node` themselves must use this host's runtime too.
  env.NODE = process.execPath;
  Object.assign(env, extra);
  const child = spawn(process.execPath, args, {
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

type SourceFile = { file: string; text: string };

export function writeProjectFiles(
  cwd: string,
  files: ReadonlyArray<{ file: string; text: string | Buffer }>,
) {
  for (const { file, text } of files) {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    writeFileSync(path.join(cwd, file), text);
  }
}

/** Puts one step on disk. An edit changes the bytes there, as an editor would. */
export function applyProjectStep(
  cwd: string,
  clean: readonly SourceFile[],
  step: { case: string; files: readonly SourceFile[]; edits: CheckEdit[] | null },
) {
  if (!step.edits) return writeProjectFiles(cwd, step.files);
  if (step.case === "malformed-edit") writeProjectFiles(cwd, clean);
  writeProjectFiles(
    cwd,
    step.files.map(({ file }, index) => ({
      file,
      text: applyCheckEdit(readFileSync(path.join(cwd, file)), step.edits![index]!),
    })),
  );
}

export function assertSourcesUnchanged(cwd: string, files: readonly SourceFile[]) {
  for (const { file, text } of files)
    assert.equal(readFileSync(path.join(cwd, file), "utf8"), text, `${file} was left alone`);
}

/** argv: <bin/vize> <directory with one project per Vue mode> <output> [platform package] */
export async function captureProjects<Project, Extra extends object>(
  observe: (launcher: string, workspace: string) => Promise<{ projects: Project[] } & Extra>,
) {
  const [launcher, workspace, output, platformPackage] = process.argv.slice(2);
  assert.ok(launcher && workspace && output);
  const { binary, token } = nativeImage(launcher, platformPackage);
  const observed = await observe(launcher, workspace);
  const capture: ProjectCapture<Project> & Extra = {
    node: process.version,
    ...(process.versions.bun ? { bun: process.versions.bun } : {}),
    os: process.platform,
    architecture: process.arch,
    ...nativeLibc(),
    binary,
    sha256: createHash("sha256").update(readFileSync(binary)).digest("hex"),
    token,
    ...observed,
  };
  writeFileSync(output, JSON.stringify(capture, null, 2), { flag: "wx" });
}
