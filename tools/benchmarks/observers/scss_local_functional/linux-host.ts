// Linux managed-family bootstrap/protocol only; never implements Sass semantics.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { hash, physical, requireExitKill, save, successful, type Commands } from "./protocol.ts";
import type { Backend, Retirement } from "./retirement.ts";

type Image = { path: string; bytes: number; sha256: string; mode: number };
type Identity = {
  python: Image;
  pythonVersion: string;
  libc: Image;
  libcVersion: string;
  mappedImages: Image[];
  strace: Image;
  helper: Image;
  monotonicNs: string;
  bootId: string;
};
export function executable(name: string, search: string): string {
  const found = search
    .split(path.delimiter)
    .map((folder) => path.join(folder, name))
    .find((file) => {
      try {
        fs.accessSync(file, fs.constants.X_OK);
        return fs.statSync(file).isFile();
      } catch {
        return false;
      }
    });
  assert(found, name + " executable unavailable");
  return fs.realpathSync(found);
}
export function authenticateHost(identity: Identity): void {
  for (const image of [
    identity.python,
    identity.strace,
    identity.libc,
    identity.helper,
    ...identity.mappedImages,
  ]) {
    const bytes = physical(image.path);
    assert.equal(bytes.length, image.bytes);
    assert.equal(hash(bytes), image.sha256);
    assert.equal(fs.statSync(image.path).mode & 0o7777, image.mode);
  }
}
export async function bootstrap(
  commands: Commands,
  driver: string,
  directory: string,
  sha: string,
  env: NodeJS.ProcessEnv,
) {
  const direct = async (label: string, program: string, argv: string[]) =>
    successful(await commands.run(label, program, argv, driver, env, 30_000, { trace: false }));
  // These fixed, read-only tool probes precede managed product work. Authenticate
  // the fresh-interpreter helper against this exact Git HEAD before executing it.
  assert.equal(
    (await direct("bootstrap-head", "git", ["--no-replace-objects", "rev-parse", "HEAD"]))
      .toString()
      .trim(),
    sha,
  );
  const helper = path.join(directory, "supervisor.py");
  assert.deepEqual(
    await direct("bootstrap-helper-git", "git", [
      "--no-replace-objects",
      "show",
      "HEAD:tools/benchmarks/observers/scss_local_functional/supervisor.py",
    ]),
    physical(helper),
  );
  const python = executable("python3", env.PATH!),
    strace = executable("strace", env.PATH!);
  const help = (await direct("strace-help", strace, ["--help"])).toString();
  requireExitKill(help);
  assert(help.includes("--interruptible"));
  assert.match(
    (await direct("strace-version", strace, ["-V"])).toString(),
    /^strace -- version 6\.8\n/,
  );
  assert.equal(
    (await direct("strace-package", "dpkg-query", ["-W", "-f=${Version}", "strace"])).toString(),
    "6.8-0ubuntu2",
  );
  const before = process.hrtime.bigint();
  const actual = JSON.parse(
    (
      await direct("python-image-identity", python, ["-I", helper, "--identify", strace])
    ).toString(),
  ) as Identity;
  const after = process.hrtime.bigint();
  assert(
    BigInt(actual.monotonicNs) >= before && BigInt(actual.monotonicNs) <= after,
    "Python and Node must share the actual Linux monotonic clock",
  );
  assert.equal(actual.python.path, python);
  assert.equal(actual.strace.path, strace);
  assert.equal(actual.helper.path, helper);
  assert.match(actual.pythonVersion, /^3\.12\./);
  assert.equal(actual.libcVersion, "2.39");
  authenticateHost(actual);
  save(path.join(commands.out, "managed-host-before.json"), actual);
  const images = [
    ...new Map(
      [actual.python, actual.strace, actual.libc, actual.helper, ...actual.mappedImages].map(
        (row) => [row.path, row],
      ),
    ).values(),
  ];
  const copies = path.join(commands.out, "managed-tool-images");
  fs.mkdirSync(copies);
  const retained = images.map((row) => {
    const copy = path.join(copies, row.sha256 + (row.path.endsWith(".py") ? ".py" : ".elf"));
    if (!fs.existsSync(copy)) fs.copyFileSync(row.path, copy, fs.constants.COPYFILE_EXCL);
    assert.equal(hash(physical(copy)), row.sha256);
    return { ...row, copy };
  });
  save(path.join(commands.out, "managed-tool-copies.json"), retained);
  commands.backend = {
    python,
    strace,
    helper,
    bootId: actual.bootId,
    expectedIdentity: actual,
    images,
  } satisfies Backend;
  return actual;
}
export async function finalHost(
  commands: Commands,
  driver: string,
  env: NodeJS.ProcessEnv,
  before: Identity,
): Promise<void> {
  authenticateHost(before);
  const result = await commands.run(
    "managed-host-finally",
    before.python.path,
    ["-I", before.helper.path, "--identify", before.strace.path],
    driver,
    env,
    30_000,
  );
  const after = JSON.parse(successful(result).toString()) as Identity;
  save(path.join(commands.out, "managed-host-finally.json"), after);
  authenticateHost(after);
  const comparable = ({ monotonicNs: _time, ...row }: Identity) => row;
  assert.deepEqual(comparable(after), comparable(before));
  const copies = JSON.parse(
    physical(path.join(commands.out, "managed-tool-copies.json")).toString(),
  ) as (Image & { copy: string })[];
  for (const row of copies) assert.equal(hash(physical(row.copy)), row.sha256);
}
export async function linuxPreflight(
  commands: Commands,
  directory: string,
  driver: string,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  for (const mode of ["complete", "timeout", "orphan", "fork", "escape"]) {
    const result = await commands.run(
      "process-control-" + mode,
      process.execPath,
      [path.join(directory, "process-child.ts"), mode],
      driver,
      env,
      mode === "complete" ? 5_000 : 2_000,
    );
    save(path.join(commands.out, "process-control-" + mode + ".json"), result);
    const proof = result.retirement as Retirement;
    assert(proof?.allChildrenReaped && proof.kernelEchild);
    assert.deepEqual(proof.errors, []);
    if (mode === "complete") successful(result);
    else assert(result.timedOut, "intentional workload timeout must never become successful");
    const rows = physical(result.stdout)
      .toString()
      .trim()
      .split("\n")
      .map(
        (line) =>
          JSON.parse(line) as {
            role: string;
            pid: number;
            child?: number;
            session?: number;
            childSession?: number;
          },
      );
    assert.equal(rows.length, ["fork", "escape"].includes(mode) ? 2 : 1);
    if (mode === "escape") {
      const root = rows.find((row) => row.role === "root")!;
      assert(root);
      assert.equal(root.childSession, root.child);
      assert.notEqual(root.childSession, root.session);
    }
    // Authored PID rows must bind to actual traced execs. Complete owning
    // kernel ECHILD, not a proc scan or a self-reported row, grants retirement.
    const trace = physical(result.trace).toString();
    for (const row of rows) {
      assert(Number.isSafeInteger(row.pid) && row.pid > 1);
      assert(
        trace
          .split("\n")
          .some(
            (line) =>
              line.startsWith(String(row.pid) + " ") &&
              line.includes("execve(") &&
              /\)\s+= 0$/.test(line),
          ),
      );
    }
  }
}
