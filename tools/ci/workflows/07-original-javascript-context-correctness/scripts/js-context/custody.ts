import { spawnSync } from "node:child_process";
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { equal, invariant, natural, parse, record, sha, text, utf8, writeJson } from "./values.ts";
export interface Result {
  stdout: Buffer;
  stderr: Buffer;
  status: { exitCode: number | null; signal: string | null; spawnError: string | null };
  supervision: Record<string, unknown>;
}
export interface Custody {
  donorRoot: string;
  env: Record<string, string>;
  deadline: number;
}
export function plain(path: string): Buffer {
  const stat = lstatSync(path);
  invariant(stat.isFile() && !stat.isSymbolicLink(), `Physical file required: ${path}`);
  return readFileSync(path);
}
export function cleanGroup(value: unknown, expectedExit: 0 | 1): void {
  const row = record(value, "supervisor terminal");
  invariant(
    row.exitCode === expectedExit &&
      row.signal === null &&
      row.spawnError === null &&
      row.budgetExhaustedBeforeSpawn === false,
    "Exact actual supervised compiler exit",
  );
  const group = record(row.groupFinalization, "group finalization");
  invariant(
    group.forcedCleanup === false &&
      group.drained === true &&
      group.termSent === false &&
      group.killSent === false,
    "A forced/live group never qualifies",
  );
}
export async function donor(
  checkout: string,
  specification: Record<string, unknown>,
): Promise<Custody> {
  const expected = text(specification.head, "donor head");
  invariant(expected === "8a15781296b725703de6f5c0931f89635aa9f62e", "Qualified donor identity");
  const root = realpathSync(join(checkout, text(specification.relativeRoot, "donor module root")));
  for (const [name, digest] of Object.entries(record(specification.files, "donor files")))
    invariant(sha(plain(join(root, name))) === digest, `Exact qualified donor ${name}`);
  const module: unknown = await import(pathToFileURL(join(root, "runner.ts")).href);
  const owner = record(module, "qualified runner module");
  invariant(
    typeof owner.childEnvironment === "function",
    "Actual qualified childEnvironment export",
  );
  const environment: unknown = Reflect.apply(owner.childEnvironment, owner, [process.env]);
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(record(environment, "qualified environment")))
    env[key] = text(value, key);
  invariant(env.HOME === process.env.HOME && env.HOME !== undefined, "Preserve actual HOME");
  env.INSTA_UPDATE = "no";
  env.INSTA_FORCE_PASS = "0";
  const deadline = Number(process.env.NATIVE_SCRIPT_WORK_DEADLINE_EPOCH_SECONDS) * 1000;
  invariant(Number.isSafeInteger(deadline) && deadline > 0, "First-step absolute work deadline");
  return { donorRoot: root, env, deadline };
}
export function run(
  context: Custody,
  executable: string,
  argv: readonly string[],
  cwd: string,
  directory: string,
  expectedExit: 0 | 1 = 0,
  deadline = context.deadline,
): Result {
  mkdirSync(directory);
  writeJson(join(directory, "invocation.json"), {
    executable,
    argv,
    cwd,
    expectedExit,
    deadline,
    parentPid: process.pid,
    environmentKeys: Object.keys(context.env).sort(),
    fixedEnvironment: {
      RUSTUP_TOOLCHAIN: context.env.RUSTUP_TOOLCHAIN,
      CARGO_TARGET_DIR: context.env.CARGO_TARGET_DIR ?? null,
      CARGO_INCREMENTAL: context.env.CARGO_INCREMENTAL,
      CARGO_BUILD_JOBS: context.env.CARGO_BUILD_JOBS,
      INSTA_UPDATE: context.env.INSTA_UPDATE,
      INSTA_FORCE_PASS: context.env.INSTA_FORCE_PASS,
      homePreserved: context.env.HOME === process.env.HOME,
    },
    startedAt: Date.now(),
  });
  const out = openSync(join(directory, "stdout.raw"), "wx"),
    err = openSync(join(directory, "stderr.raw"), "wx");
  let status: Result["status"];
  try {
    const child = spawnSync(
      process.execPath,
      [join(context.donorRoot, "budget.ts"), directory, String(deadline), executable, ...argv],
      { cwd, env: context.env, stdio: ["ignore", out, err] },
    );
    status = {
      exitCode: child.status,
      signal: child.signal,
      spawnError: child.error?.message ?? null,
    };
  } catch (error: unknown) {
    status = {
      exitCode: null,
      signal: null,
      spawnError: error instanceof Error ? error.message : String(error),
    };
  } finally {
    closeSync(out);
    closeSync(err);
  }
  writeJson(join(directory, "status.json"), { ...status, finishedAt: Date.now() });
  const stdout = plain(join(directory, "stdout.raw")),
    stderr = plain(join(directory, "stderr.raw"));
  writeJson(join(directory, "streams.json"), {
    stdoutBytes: stdout.length,
    stdoutSha256: sha(stdout),
    stderrBytes: stderr.length,
    stderrSha256: sha(stderr),
  });
  // All actual raw bytes/status above precede decoding or admission below.
  const supervision = record(
    parse(plain(join(directory, "supervisor-status.json"))),
    "actual supervisor terminal",
  );
  const started = record(
    parse(plain(join(directory, "supervisor-started.json"))),
    "actual supervisor PID provenance",
  );
  invariant(
    natural(started.pid, "helper PID") > 1 &&
      natural(started.supervisorPid, "supervisor PID") > 1 &&
      started.parentPid === process.pid,
    "Actual owned process PID chain",
  );
  equal(started.payload, { executable, argv }, "Actual supervisor payload identity");
  equal(started.deadline, deadline, "Shared absolute deadline identity");
  invariant(
    natural(supervision.finishedAtMilliseconds, "group finalized milliseconds") <= deadline,
    "Owned group finalized within absolute deadline",
  );
  invariant(
    status.exitCode === expectedExit && status.signal === null && status.spawnError === null,
    "Actual helper exit/signal/error",
  );
  cleanGroup(supervision, expectedExit);
  return { stdout, stderr, status, supervision };
}
export function git(
  context: Custody,
  cwd: string,
  argv: readonly string[],
  directory: string,
  deadline = context.deadline,
): string {
  return utf8(run(context, "git", argv, cwd, directory, 0, deadline).stdout);
}
export function assertOutside(source: string, target: string): void {
  const path = relative(realpathSync(source), resolve(target));
  invariant(
    path.startsWith("../") && relative(resolve(target), realpathSync(source)).startsWith("../"),
    "Artifact/target must be outside source",
  );
}
export function validateList(bytes: Uint8Array, names: readonly string[]): void {
  const lines = utf8(bytes).trim().split("\n");
  const actual = lines.filter((line) => line.endsWith(": test")).map((line) => line.slice(0, -6));
  equal([...actual].sort(), [...names].sort(), "Exact original filtered test list");
  invariant(
    new Set(actual).size === names.length && actual.length > 0,
    "Unique nonempty listed tests",
  );
  equal(
    lines.filter((line) => !line.endsWith(": test") && line !== ""),
    [`${names.length} tests, 0 benchmarks`],
    "No unclassified/bench test list rows",
  );
}
export function validateRuntime(bytes: Uint8Array, name: string): void {
  const lines = utf8(bytes).split("\n");
  equal(
    lines.filter((line) => line.startsWith("running ")),
    ["running 1 test"],
    "One exact runtime case",
  );
  equal(
    lines.filter((line) => line.startsWith("test ") && !line.startsWith("test result:")),
    [`test ${name} ... ok`],
    "Only named runtime passed",
  );
  const summaries = lines.filter((line) => line.startsWith("test result:"));
  invariant(
    summaries.length === 1 &&
      /^test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;(?: finished in [^\r\n]*)?$/.test(
        summaries[0] ?? "",
      ),
    "Exact one passing runtime, no skip/failure",
  );
}
