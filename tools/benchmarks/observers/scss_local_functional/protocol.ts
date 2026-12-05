// Functional custody only. Cargo framing/early retention adapts the reviewed
// SSR driver b8a54cd26ca9658e15f31ac762ac1812a59c2a5c (capture SHA ec037c6d...).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { retirement, tracerStatus, type Backend } from "./retirement.ts";

export const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
export function save(file: string, value: unknown): void {
  const fd = fs.openSync(file, "wx");
  try {
    fs.writeFileSync(fd, JSON.stringify(value, null, 2) + "\n");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
export function physical(file: string): Buffer {
  const stat = fs.lstatSync(file);
  assert(stat.isFile() && !stat.isSymbolicLink(), file);
  assert.equal(fs.realpathSync(file), path.resolve(file), file);
  return fs.readFileSync(file);
}
export function requireExitKill(help: string): void {
  assert(/^\s+--kill-on-exit(?:\s|$)/m.test(help), "strace must advertise --kill-on-exit");
}
export type Result = {
  status: number | null;
  signal: string | null;
  timedOut: boolean;
  error?: string;
  pid?: number;
  stdout: string;
  stderr: string;
  trace: string;
  retirement?: unknown;
  supervisorStatus?: number | null;
  supervisorSignal?: string | null;
};
export class Commands {
  sequence = 0;
  nativeExecutions = 0;
  readonly started = performance.now();
  cleanup = false;
  quiescent = true;
  readonly bootStarted = process.hrtime.bigint();
  backend: Backend | undefined;
  readonly out: string;
  readonly primaryMs: number;
  readonly finalMs: number;
  readonly spawnChild: typeof spawn;
  readonly persist: typeof save;
  constructor(
    out: string,
    primaryMs: number,
    finalMs: number,
    spawnChild: typeof spawn = spawn,
    persist: typeof save = save,
  ) {
    this.out = out;
    this.primaryMs = primaryMs;
    this.finalMs = finalMs;
    this.spawnChild = spawnChild;
    this.persist = persist;
  }
  async run(
    label: string,
    executable: string,
    argv: string[],
    cwd: string,
    env: NodeJS.ProcessEnv,
    capMs: number,
    options: { native?: boolean; stdin?: string; trace?: boolean } = {},
  ): Promise<Result> {
    assert(this.quiescent, "previous managed family retirement is incomplete; no next command");
    assert(/^[a-z0-9-]+$/.test(label));
    const remaining =
      (this.cleanup ? this.finalMs : this.primaryMs) - (performance.now() - this.started);
    assert(remaining > 0, "functional campaign deadline");
    const deadlineAt = performance.now() + Math.min(capMs, remaining);
    const stem = path.join(this.out, `${String(++this.sequence).padStart(3, "0")}-${label}`);
    const stdout = stem + ".stdout.bin",
      stderr = stem + ".stderr.bin",
      trace = stem + ".trace";
    const traced = options.trace !== false;
    assert(!options.native || traced, "native work requires kernel supervision");
    if (traced) assert(this.backend, "authenticated Linux supervisor backend required");
    const operationDeadlineNs =
      process.hrtime.bigint() +
      BigInt(Math.max(0, Math.floor((deadlineAt - performance.now()) * 1e6)));
    const retirementFile = stem + ".retirement.json",
      config = stem + ".managed-command.json";
    if (traced)
      save(config, {
        strace: this.backend!.strace,
        executable,
        argv,
        trace,
        environment: env,
        bootId: this.backend!.bootId,
        expectedIdentity: this.backend!.expectedIdentity,
        expectedImages: this.backend!.images,
        operationDeadlineNs: String(operationDeadlineNs),
        globalFinalDeadlineNs: String(this.bootStarted + BigInt(this.finalMs) * 1_000_000n),
        events: stem + ".kernel-events.jsonl",
        receipt: retirementFile,
        childConfig: stem + ".child-config.json",
        childBirth: stem + ".child-birth.json",
        stopFile: stem + ".stop.json",
        nodePid: process.pid,
      });
    const actual = traced
      ? ([this.backend!.python, ["-I", this.backend!.helper, config]] as const)
      : ([executable, argv] as const);
    const input = options.stdin ? fs.openSync(options.stdin, "r") : undefined;
    const outFd = fs.openSync(
      stdout,
      fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY | fs.constants.O_DSYNC,
      0o600,
    );
    const errFd = fs.openSync(
      stderr,
      fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY | fs.constants.O_DSYNC,
      0o600,
    );
    this.persist(stem + ".start.json", {
      executable,
      argv,
      cwd,
      parentPid: process.pid,
      environmentKeys: Object.keys(env).sort(),
      environment: Object.fromEntries(
        Object.entries(env).filter(([key]) =>
          [
            "PATH",
            "LANG",
            "LC_ALL",
            "CARGO_TARGET_DIR",
            "CARGO_INCREMENTAL",
            "CARGO_BUILD_JOBS",
            "RUSTUP_TOOLCHAIN",
            "NODE_PATH",
            "VIZE_SCSS_LOCAL_REFERENCE_OUTPUT",
          ].includes(key),
        ),
      ),
      stdin: options.stdin
        ? {
            file: options.stdin,
            bytes: physical(options.stdin).length,
            sha256: hash(physical(options.stdin)),
          }
        : null,
      actualExecutable: actual[0],
      actualArgv: actual[1],
      capMs: Math.min(capMs, remaining),
      startedAt: new Date().toISOString(),
    });
    let pid: number | undefined,
      timedOut = false,
      failure: string | undefined;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    let result: Result;
    try {
      assert(performance.now() < deadlineAt, "command deadline exhausted before spawn");
      if (traced) this.quiescent = false;
      const child = this.spawnChild(actual[0], [...actual[1]], {
        cwd,
        env,
        stdio: [input ?? "ignore", outFd, errFd],
      });
      let closed = false;
      const completion = new Promise<{ code: number | null; signal: string | null }>((resolve) => {
        child.once("error", (error) => {
          failure = String(error);
        });
        child.once("close", (code, signal) => {
          closed = true;
          resolve({ code, signal });
        });
      });
      const signalOwned = (signal: "SIGTERM" | "SIGKILL") => {
        if (!closed)
          try {
            child.kill(signal);
          } catch (error) {
            failure = `${failure ?? ""} ${signal}: ${error}`;
          }
      };
      const retire = () => {
        signalOwned("SIGTERM");
        const remainingFinalMs = Number(
          (this.bootStarted + BigInt(this.finalMs) * 1_000_000n - process.hrtime.bigint()) /
            1_000_000n,
        );
        killTimer ??= setTimeout(
          () => signalOwned("SIGKILL"),
          Math.max(0, Math.min(5_000, remainingFinalMs)),
        );
      };
      // Arm observations/deadline before any post-spawn receipt I/O. Every
      // exception waits for the owned supervisor and validates kernel family
      // retirement before outer custody can run.
      const deadline = setTimeout(
        () => {
          timedOut = true;
          retire();
        },
        Math.max(0, deadlineAt - performance.now()),
      );
      try {
        pid = child.pid;
        if (options.native && pid) this.nativeExecutions++;
        this.persist(stem + ".spawn.json", {
          pid: pid ?? null,
          managedSupervisor: traced,
          nativeInvocation: Boolean(options.native),
          spawnedAt: new Date().toISOString(),
        });
        const status = await completion;
        if (performance.now() >= deadlineAt) timedOut = true;
        const proof = traced
          ? retirement(JSON.parse(physical(retirementFile).toString()), pid, hash(physical(config)))
          : undefined;
        if (proof) this.quiescent = true;
        result = {
          ...(proof ? tracerStatus(proof) : { status: status.code, signal: status.signal }),
          timedOut,
          error:
            failure ??
            (proof && (proof.errors.length || status.code !== 0 || status.signal)
              ? JSON.stringify({ supervisor: status, errors: proof.errors })
              : undefined),
          pid,
          stdout,
          stderr,
          trace,
          retirement: proof,
          supervisorStatus: status.code,
          supervisorSignal: status.signal,
        };
        if (proof?.timedOut) result.timedOut = true;
      } catch (error) {
        clearTimeout(deadline);
        retire();
        await completion;
        if (traced) {
          try {
            retirement(
              JSON.parse(physical(retirementFile).toString()),
              pid,
              hash(physical(config)),
            );
            this.quiescent = true;
          } catch {
            this.quiescent = false;
          }
        }
        throw error;
      } finally {
        clearTimeout(deadline);
        if (killTimer) clearTimeout(killTimer);
      }
    } finally {
      fs.fsyncSync(outFd);
      fs.fsyncSync(errFd);
      fs.closeSync(outFd);
      fs.closeSync(errFd);
      if (input !== undefined) fs.closeSync(input);
    }
    this.persist(stem + ".end.json", {
      ...result,
      stdoutBytes: fs.statSync(stdout).size,
      stderrBytes: fs.statSync(stderr).size,
      stdoutSha256: hash(physical(stdout)),
      stderrSha256: hash(physical(stderr)),
      endedAt: new Date().toISOString(),
      quiescence: traced
        ? "authenticated managed subreaper waitid ALL/__WALL until kernel ECHILD; actual waits retained"
        : "bootstrap tool only",
    });
    return result;
  }
}
export function successful(result: Result): Buffer {
  assert(
    !result.timedOut && !result.error && result.status === 0 && result.signal === null,
    JSON.stringify({ ...result, diagnostic: fs.readFileSync(result.stderr, "utf8") }),
  );
  return physical(result.stdout);
}

export type Messages = {
  records: { line: number; value: Record<string, unknown> }[];
  verbose: { line: number; prefix: string }[];
  refusals: { line: number; message: string }[];
};
export function readCargoMessages(raw: Buffer, prefixes: Set<string>): Messages {
  const records: Messages["records"] = [],
    verbose: Messages["verbose"] = [],
    refusals: Messages["refusals"] = [];
  const reasons = new Set([
    "compiler-artifact",
    "compiler-message",
    "build-script-executed",
    "build-finished",
  ]);
  for (const [index, line] of raw.toString("utf8").split("\n").entries()) {
    if (line === "") continue;
    const prefix = /^\[([A-Za-z0-9_.+\-]+ [^\]\r\n]+)\](?: |$)/.exec(line);
    if (prefix && prefixes.has(prefix[1]!)) {
      verbose.push({ line: index + 1, prefix: prefix[1]! });
      continue;
    }
    try {
      const value = JSON.parse(line) as unknown;
      assert(value && typeof value === "object" && !Array.isArray(value));
      const record = value as Record<string, unknown>;
      records.push({ line: index + 1, value: record });
      if (typeof record.reason !== "string" || !reasons.has(record.reason))
        refusals.push({ line: index + 1, message: "unknown Cargo JSON reason" });
      if (
        record.reason === "compiler-artifact" &&
        record.executable !== null &&
        typeof record.executable !== "string"
      )
        refusals.push({ line: index + 1, message: "invalid reported executable" });
    } catch (error) {
      refusals.push({ line: index + 1, message: String(error) });
    }
  }
  return { records, verbose, refusals };
}
export type Image = {
  original: string;
  copy: string;
  bytes: number;
  sha256: string;
  artifact: Record<string, unknown>;
};
export function retainCargoExecutables(
  parsed: Messages,
  target: string,
  out: string,
): { images: Image[]; refusals: unknown[] } {
  const images: Image[] = [],
    refusals: unknown[] = [];
  for (const { line, value } of parsed.records) {
    if (value.reason !== "compiler-artifact" || typeof value.executable !== "string") continue;
    try {
      const original = value.executable;
      assert(path.isAbsolute(original) && original.startsWith(target + path.sep));
      const bytes = physical(original),
        copy = path.join(out, `reported-${line}.elf`);
      fs.writeFileSync(copy, bytes, { flag: "wx", mode: 0o755 });
      images.push({ original, copy, bytes: bytes.length, sha256: hash(bytes), artifact: value });
    } catch (error) {
      refusals.push({ line, message: String(error) });
    }
  }
  return { images, refusals };
}
export function authenticateImage(image: Image): void {
  for (const file of [image.original, image.copy]) {
    const bytes = physical(file);
    assert.equal(bytes.length, image.bytes);
    assert.equal(hash(bytes), image.sha256);
    assert(fs.statSync(file).mode & 0o111);
    assert.equal(bytes.subarray(0, 6).toString("hex"), "7f454c460201");
    assert.equal(bytes.readUInt16LE(18), 62);
  }
}

// Cargo's quoted command is parsed as data, never evaluated by a shell.
export function shellWords(source: string): string[] {
  const words: string[] = [];
  let word = "",
    quote = "",
    active = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    if (quote === "'") {
      if (char === "'") quote = "";
      else word += char;
      continue;
    }
    if (char === '"') {
      quote = quote === '"' ? "" : '"';
      active = true;
      continue;
    }
    if (!quote && char === "'") {
      quote = char;
      active = true;
      continue;
    }
    if (char === "\\") {
      const next = source[++i];
      assert(next !== undefined, "unfinished command escape");
      if (quote === '"' && !['"', "\\", "$", "`", "\n"].includes(next)) word += "\\";
      if (next !== "\n") word += next;
      active = true;
      continue;
    }
    if (!quote && /\s/.test(char)) {
      if (active) words.push(word);
      word = "";
      active = false;
      continue;
    }
    assert(quote || !/[;&|<>`$]/.test(char), "unquoted shell operator");
    word += char;
    active = true;
  }
  assert(!quote, "unfinished command quote");
  if (active) words.push(word);
  return words;
}
export function verifyRustc(
  diagnostic: string,
  name: string,
  source: string,
  target: string,
  features: string[],
): { line: string; argv: string[] } {
  const rows = diagnostic.split("\n").flatMap((line) => {
    const match = /^\s*Running `([\s\S]*)`$/.exec(line);
    if (!match) return [];
    const argv = shellWords(match[1]!);
    const at = argv.indexOf("--crate-name");
    return at >= 0 && argv[at + 1] === name && argv.includes("--test") ? [{ line, argv }] : [];
  });
  assert.equal(rows.length, 1, `one actual rustc owner for ${name}`);
  const row = rows[0]!;
  assert(
    row.argv.includes(source) ||
      row.argv.includes(path.relative(path.resolve(source, "../../../.."), source)),
  );
  const option = (key: string) => row.argv[row.argv.indexOf(key) + 1];
  assert.equal(option("--out-dir"), path.join(target, "ci/deps"));
  const codegen = row.argv.flatMap((value, index) =>
    value === "-C" ? [row.argv[index + 1]!] : value.startsWith("-C") ? [value.slice(2)] : [],
  );
  assert.deepEqual(
    codegen.filter((value) => value.startsWith("codegen-units=")),
    ["codegen-units=256"],
  );
  assert(!codegen.some((value) => /^opt-level=/.test(value) && value !== "opt-level=0"));
  assert(!codegen.some((value) => /^debuginfo=/.test(value) && value !== "debuginfo=0"));
  for (const key of ["debug-assertions", "overflow-checks"]) {
    const values = codegen.filter((value) => value.startsWith(key + "="));
    assert(values.length <= 1);
    assert(
      values.every((value) => ["yes", "on", "true", "1"].includes(value.slice(key.length + 1))),
      key + " must retain pinned opt0 default true",
    );
  }
  const cfg = row.argv.flatMap((value, index) =>
    value === "--cfg" ? [row.argv[index + 1]!] : value.startsWith("--cfg=") ? [value.slice(6)] : [],
  );
  const actualFeatures = cfg
    .filter((value) => /^feature\s*=/.test(value))
    .map((value) => {
      const match = /^feature="([^"]+)"$/.exec(value);
      assert(match, "invalid quoted feature cfg");
      return match[1]!;
    });
  assert.deepEqual(
    actualFeatures.sort(),
    [...features].sort(),
    "actual rustc role features exact, no duplicates",
  );
  return row;
}
export function parseTestList(bytes: Buffer): string[] {
  const lines = bytes.toString().trim().split("\n").filter(Boolean);
  for (const line of lines)
    assert(
      /: test$/.test(line) || /^\d+ tests?, 0 benchmarks?$/.test(line),
      "unknown libtest list output",
    );
  return lines
    .filter((line) => line.endsWith(": test"))
    .map((line) => line.slice(0, -6))
    .sort();
}
