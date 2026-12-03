/** Retain build bytes and process identity before strict Cargo JSON admission. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { requireTransport } from "../../.github/actions/qualify-normal-observer/command.ts";
import type { CommandCapture } from "../../.github/actions/qualify-normal-observer/command.ts";
import type { ObserverBudget } from "../../.github/actions/qualify-normal-observer/budget.ts";
import { assertNoCompilerInstrumentation } from "./build-environment.ts";
import { captureNativeCommand } from "./observer.ts";
import { fatalUtf8, object, parseJson, save, sha } from "./protocol.ts";

/** Decode Cargo's quoted display words without invoking a shell. */
function commandWords(text: string): string[] {
  const words: string[] = [];
  let word = "",
    started = false,
    quote: "'" | '"' | null = null;
  const emit = (): void => {
    if (started) words.push(word);
    word = "";
    started = false;
  };
  for (let at = 0; at < text.length; at++) {
    const char = text[at]!;
    if (quote === "'") {
      if (char === quote) quote = null;
      else word += char;
    } else if (char === "\\") {
      const next = text[++at];
      assert.notEqual(next, undefined, "unterminated displayed command escape");
      if (quote === '"' && !["$", "`", '"', "\\"].includes(next!)) word += "\\";
      word += next;
      started = true;
    } else if (quote === '"') {
      if (char === quote) quote = null;
      else word += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      started = true;
    } else if (/\s/u.test(char)) emit();
    else {
      word += char;
      started = true;
    }
  }
  assert.equal(quote, null, "unterminated displayed command quote");
  emit();
  return words;
}
function optionValues(args: string[], name: string): string[] {
  const values: string[] = [];
  for (let at = 0; at < args.length; at++) {
    const arg = args[at]!;
    if (arg === name) {
      assert.ok(args[at + 1]);
      values.push(args[++at]!);
    } else if (arg.startsWith(name + "=")) values.push(arg.slice(name.length + 1));
  }
  return values;
}

/** Require one unambiguous actual main-crate command even with one -v. */
export function mainCompilerInvocation(stderr: string, profile: "ci-opt" | "release"): string {
  const commands = stderr
    .replace(/\u001b\[[0-9;]*m/gu, "")
    .split("\n")
    .filter(
      (line) =>
        /^\s*Running `[^`]+`$/u.test(line) &&
        line.includes(" --crate-name vize ") &&
        line.includes(" --crate-type bin ") &&
        line.includes(" crates/vize/src/main.rs "),
    );
  assert.equal(commands.length, 1, "one actual main-crate compiler command required");
  const command = commands[0]!;
  assertNoCompilerInstrumentation(command);
  const words = commandWords(command.trim().slice("Running `".length, -1));
  const compiler = words
    .map((word, index) => (/(?:^|\/)rustc$/u.test(word) ? index : -1))
    .filter((index) => index >= 0);
  assert.equal(compiler.length, 1, "one rustc executable required");
  const args = words.slice(compiler[0]! + 1);
  assert.deepEqual(optionValues(args, "--crate-name"), ["vize"]);
  assert.deepEqual(optionValues(args, "--crate-type"), ["bin"]);
  assert.equal(args.filter((arg) => arg === "crates/vize/src/main.rs").length, 1);
  assert.deepEqual(
    optionValues(args, "--cfg")
      .filter((value) => value.startsWith("feature="))
      .map((value) => /^feature="([^"]+)"$/u.exec(value)?.[1])
      .sort(),
    ["default", "glyph", "maestro"],
  );
  const codegen: string[] = [];
  for (let at = 0; at < args.length; at++) {
    const arg = args[at]!;
    if (arg === "-C" || arg === "--codegen") {
      assert.ok(args[at + 1]);
      codegen.push(args[++at]!);
    } else if (arg.startsWith("-C")) codegen.push(arg.slice(2));
    else if (arg.startsWith("--codegen=")) codegen.push(arg.slice("--codegen=".length));
  }
  for (const [name, value] of [
    ["opt-level", "3"],
    ["lto", profile === "release" ? "fat" : "thin"],
    ["codegen-units", profile === "release" ? "1" : "16"],
  ])
    assert.deepEqual(
      codegen.filter((flag) => flag === name || flag.startsWith(name + "=")),
      [name + "=" + value],
      `actual ${name} must have exactly one expected value`,
    );
  return command;
}

/** Every Cargo line is admitted identically by the legacy fixture and owned production paths. */
export function admitCargoOutput(stdout: Buffer, stderr: Buffer): Record<string, unknown>[] {
  assertNoCompilerInstrumentation(fatalUtf8(stderr));
  // Refuse every non-JSON line, including -vv build-script output. Never filter it.
  return fatalUtf8(stdout)
    .trim()
    .split("\n")
    .map((line) => object(parseJson(line)));
}

/** Leave room for observer persistence and the owned group's finalization. */
export function guardedPayloadMs(
  budget: ObserverBudget,
  maximumMs: 60000 | 1800000,
  now = Date.now(),
): number {
  const available = budget.workDeadlineMs - now - 15000;
  assert.ok(Number.isSafeInteger(available) && available > 0, "shared build work window exhausted");
  return Math.min(maximumMs, available);
}

export interface GuardedBuildCapture {
  stdout: Buffer;
  stderr: Buffer;
  outcome: CommandCapture;
  processReceipt: { path: string; sha256: string };
  observationFailure?: { error: unknown };
}

/** Both raw streams and the exact terminal/group outcome precede every refusal. */
export function admitGuardedCapture(
  outcome: CommandCapture,
  cwd: string,
  prefix: string,
): GuardedBuildCapture {
  const read = (file: string): { bytes: Buffer | null; identity: unknown } => {
    try {
      const stat = fs.lstatSync(file);
      assert.ok(stat.isFile() && !stat.isSymbolicLink(), "physical guarded build stream required");
      const bytes = fs.readFileSync(file);
      return { bytes, identity: { path: file, bytes: bytes.length, sha256: sha(bytes) } };
    } catch (error: unknown) {
      return { bytes: null, identity: { path: file, error: String(error) } };
    }
  };
  const stdout = read(outcome.stdoutFile),
    stderr = read(outcome.stderrFile),
    receipt = prefix + ".process.json";
  save(receipt, {
    command: outcome.command,
    cwd,
    status: outcome.direct?.status ?? null,
    signal: outcome.direct?.signal ?? null,
    error: outcome.direct?.error ?? null,
    stdout: stdout.identity,
    stderr: stderr.identity,
    guardian: outcome,
  });
  requireTransport(outcome);
  assert.equal(outcome.direct.status, 0, `build/metadata failed; preserve ${receipt}`);
  assert.equal(outcome.direct.signal, null);
  assert.equal(outcome.direct.error, null);
  assert.equal(outcome.direct.nativeError, null);
  assert.equal(outcome.direct.directClosed, true);
  assert.equal(outcome.group.status, 0);
  assert.equal(outcome.group.signal, null);
  assert.ok(
    stdout.bytes !== null && stderr.bytes !== null,
    "both actual raw build streams required",
  );
  return {
    stdout: stdout.bytes,
    stderr: stderr.bytes,
    outcome,
    processReceipt: { path: receipt, sha256: sha(fs.readFileSync(receipt)) },
  };
}

export type CapturedBuildCommand =
  | { ok: true; outcome: CommandCapture }
  | { ok: false; error: unknown };
export type BuildObservation = () => void | Promise<void>;

/** A failed observation is secondary to the original capture/admission refusal. */
export async function admitObservedCapture(
  captured: CapturedBuildCommand,
  cwd: string,
  prefix: string,
  observe?: BuildObservation,
): Promise<GuardedBuildCapture> {
  let observation: { ok: true } | { ok: false; error: unknown } = { ok: true };
  try {
    await observe?.();
  } catch (error: unknown) {
    observation = { ok: false, error };
  }
  const retainSecondary = (primaryError: unknown, primaryPresent: boolean): void => {
    if (observation.ok) return;
    try {
      save(prefix + ".observation-error.json", {
        primaryPresent,
        callerAdmissionPending: !primaryPresent,
        primaryError: primaryPresent ? String(primaryError) : null,
        observationError: String(observation.error),
        productAdmission: false,
      });
    } catch {
      /* A secondary evidence-write failure cannot replace the original refusal. */
    }
  };
  if (!captured.ok) {
    retainSecondary(captured.error, true);
    throw captured.error;
  }
  let admitted: GuardedBuildCapture;
  try {
    admitted = admitGuardedCapture(captured.outcome, cwd, prefix);
  } catch (error: unknown) {
    retainSecondary(error, true);
    throw error;
  }
  if (!observation.ok) {
    retainSecondary(undefined, false);
    return { ...admitted, observationFailure: { error: observation.error } };
  }
  return admitted;
}

/** Production never uses buffered spawnSync for Cargo or native build metadata. */
export async function guardedCapture(
  command: [string, ...string[]],
  cwd: string,
  environment: NodeJS.ProcessEnv,
  prefix: string,
  budget: ObserverBudget,
  maximumMs: 60000 | 1800000,
  observe?: BuildObservation,
): Promise<GuardedBuildCapture> {
  let captured: CapturedBuildCommand;
  try {
    captured = {
      ok: true,
      outcome: await captureNativeCommand({
        command,
        cwd,
        env: environment,
        rawDirectory: prefix + ".guardian",
        stdoutFile: prefix + ".jsonl",
        stderrFile: prefix + ".stderr",
        budget,
        phase: "work",
        maximumPayloadMs: guardedPayloadMs(budget, maximumMs),
      }),
    };
  } catch (error: unknown) {
    captured = { ok: false, error };
  }
  return await admitObservedCapture(captured, cwd, prefix, observe);
}

/** Legacy lightweight fixture API; production uses guardedCapture. */
export function captureBuild(
  command: [string, ...string[]],
  cwd: string,
  environment: NodeJS.ProcessEnv,
  prefix: string,
): Record<string, unknown>[] {
  const stdoutPath = prefix + ".jsonl",
    stderrPath = prefix + ".stderr";
  const stdout = fs.openSync(stdoutPath, "wx");
  let result: ReturnType<typeof spawnSync>;
  try {
    const stderr = fs.openSync(stderrPath, "wx");
    try {
      result = spawnSync(command[0], command.slice(1), {
        cwd,
        env: environment,
        stdio: ["ignore", stdout, stderr],
      });
    } finally {
      fs.closeSync(stderr);
    }
  } finally {
    fs.closeSync(stdout);
  }
  const rawOut = fs.readFileSync(stdoutPath),
    rawErr = fs.readFileSync(stderrPath);
  save(prefix + ".process.json", {
    command,
    cwd,
    status: result.status,
    signal: result.signal,
    error: result.error
      ? {
          name: result.error.name,
          message: result.error.message,
          code:
            typeof Reflect.get(result.error, "code") === "string"
              ? Reflect.get(result.error, "code")
              : null,
        }
      : null,
    stdout: { path: stdoutPath, bytes: rawOut.length, sha256: sha(rawOut) },
    stderr: { path: stderrPath, bytes: rawErr.length, sha256: sha(rawErr) },
  });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, `build failed; preserve ${stderrPath}`);
  return admitCargoOutput(rawOut, rawErr);
}
