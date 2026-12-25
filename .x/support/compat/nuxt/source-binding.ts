// Qualify the actual source-built addon before the existing Nuxt fixture runs.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  nativeHistoryDirectory,
  nativeHistoryReceipt,
  validateNativeHistoryBuild,
} from "../../../../npm/native/scripts/formatter-history-build.mts";
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  asStringArray,
  at,
  readJson,
} from "../../json-value.ts";
import type { JsonRecord } from "../../json-value.ts";

export interface SourceFixture {
  filename: string;
  source: string;
  authoredFilename?: string;
}
export interface SourceBindingCustody {
  schema: string;
  version: number;
  source: { head: string; [key: string]: unknown };
  profile: string;
  features: unknown;
  binary: { path: string; sha256: string };
  calls: string;
  backends?: readonly string[];
  fixtures: SourceFixture[];
}
/** Narrow a custody file written by `prepareNuxtSourceBinding`. */
export function parseSourceBindingCustody(value: unknown): SourceBindingCustody {
  const custody = asRecord(value, "source-binding custody");
  const source = asRecord(custody.source, "custody.source");
  const binary = asRecord(custody.binary, "custody.binary");
  return {
    ...custody,
    schema: asString(custody.schema, "custody.schema"),
    version: asNumber(custody.version, "custody.version"),
    source: { ...source, head: asString(source.head, "custody.source.head") },
    profile: asString(custody.profile, "custody.profile"),
    features: custody.features,
    binary: {
      path: asString(binary.path, "custody.binary.path"),
      sha256: asString(binary.sha256, "custody.binary.sha256"),
    },
    calls: asString(custody.calls, "custody.calls"),
    backends:
      custody.backends === undefined ? undefined : asStringArray(custody.backends, "backends"),
    fixtures: asArray(custody.fixtures, "custody.fixtures").map((entry) => {
      const fixture = asRecord(entry, "fixture");
      return {
        filename: asString(fixture.filename, "fixture.filename"),
        source: asString(fixture.source, "fixture.source"),
        ...(fixture.authoredFilename === undefined
          ? {}
          : { authoredFilename: asString(fixture.authoredFilename, "fixture.authoredFilename") }),
      };
    }),
  };
}

export function readSourceBindingCustody(file: string): SourceBindingCustody {
  return parseSourceBindingCustody(readJson(file));
}

export interface SourceBindingOptions {
  backends?: readonly string[];
  fixtureDirectory?: string;
  runtimeFixtureDirectory?: string;
}

/** Bind isolated physical copies to the independent git-tracked fixture bytes. */
export function relocateNuxtSourceFixtures(
  fixtures: readonly SourceFixture[],
  authoredDirectory: string,
  runtimeDirectory: string,
): SourceFixture[] {
  const authored = fs.realpathSync(authoredDirectory);
  const runtime = fs.realpathSync(runtimeDirectory);
  return fixtures.map((fixture) => {
    assert.equal(
      fixture.authoredFilename,
      undefined,
      "a fixture cannot acquire a second relocation",
    );
    const original = fs.realpathSync(fixture.filename);
    const relative = path.relative(authored, original);
    assert.ok(
      relative &&
        !path.isAbsolute(relative) &&
        relative !== ".." &&
        !relative.startsWith(`..${path.sep}`),
    );
    const originalBytes = fs.readFileSync(original);
    assert.equal(originalBytes.toString("utf8"), fixture.source, "the authored fixture changed");
    const filename = fs.realpathSync(path.join(runtime, relative));
    const physical = path.relative(runtime, filename);
    assert.ok(
      physical &&
        !path.isAbsolute(physical) &&
        physical !== ".." &&
        !physical.startsWith(`..${path.sep}`),
      "the physical fixture must stay inside the isolated workspace",
    );
    assert.deepEqual(
      fs.readFileSync(filename),
      originalBytes,
      "the isolated fixture must retain every authored byte",
    );
    return { filename, source: fixture.source, authoredFilename: original };
  });
}

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const preload = fileURLToPath(new URL("./source-binding-preload.cjs", import.meta.url));

export function prepareNuxtSourceBinding(
  root: string,
  artifacts: string,
  options: SourceBindingOptions = {},
) {
  for (const key of [
    "NAPI_RS_NATIVE_LIBRARY_PATH",
    "NAPI_RS_FORCE_WASI",
    "VIZE_NUXT_NATIVE_CUSTODY",
  ])
    assert.ok(!process.env[key], `ambient ${key} cannot qualify the source binding`);
  const nativeDir = path.join(root, "npm/native");
  const receipt = asRecord(readJson(nativeHistoryReceipt(nativeDir)), "native history receipt");
  validateNativeHistoryBuild(nativeDir, receipt);
  const source = asRecord(receipt.source, "receipt.source");
  const head = asString(source.head, "receipt.source.head");
  if (process.env.GITHUB_SHA) assert.equal(head, process.env.GITHUB_SHA);
  const frozenPath = asString(at(receipt, "frozen", "path"), "receipt.frozen.path");
  const frozenSha256 = asString(at(receipt, "frozen", "sha256"), "receipt.frozen.sha256");
  const directory = path.join(artifacts, "source-native");
  fs.mkdirSync(directory);
  const binary = path.join(directory, "source-native.node");
  fs.copyFileSync(frozenPath, binary, fs.constants.COPYFILE_EXCL);
  assert.equal(sha256(fs.readFileSync(binary)), frozenSha256);
  for (const name of [
    "build-receipt.json",
    "cargo.stdout.bin",
    "cargo.stderr.bin",
    "build-process.json",
  ])
    fs.copyFileSync(path.join(nativeHistoryDirectory(nativeDir), name), path.join(directory, name));
  const fixtureDirectory =
    options.fixtureDirectory ?? "tools/support/compat/nuxt/fixtures/nuxt3-module-build";
  const fixtures = execFileSync("git", ["ls-files", "-z", "--", fixtureDirectory], { cwd: root })
    .toString()
    .split("\0")
    .filter((name) => name.endsWith(".vue"))
    .map((name) => ({
      filename: fs.realpathSync(path.join(root, name)),
      source: fs.readFileSync(path.join(root, name), "utf8"),
    }));
  const custody: SourceBindingCustody = {
    schema: "vize.nuxt.source-binding",
    version: 1,
    source: { ...source, head },
    profile: "dev",
    features: at(receipt, "emitted", "cargo", "features"),
    binary: { path: fs.realpathSync(binary), sha256: frozenSha256 },
    calls: path.join(directory, "native-calls.jsonl"),
    backends: options.backends ?? ["client", "ssr"],
    fixtures:
      options.runtimeFixtureDirectory === undefined
        ? fixtures
        : relocateNuxtSourceFixtures(
            fixtures,
            path.join(root, fixtureDirectory),
            options.runtimeFixtureDirectory,
          ),
  };
  const configuration = path.join(directory, "custody.json");
  fs.writeFileSync(configuration, JSON.stringify(custody, null, 2) + "\n", { flag: "wx" });
  return {
    custody,
    environment: {
      ...process.env,
      VIZE_NUXT_NATIVE_CUSTODY: configuration,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --require=${JSON.stringify(preload)}`.trim(),
    },
    verify(transformedFixtures?: readonly SourceFixture[]) {
      validateNativeHistoryBuild(nativeDir, receipt);
      assert.equal(sha256(fs.readFileSync(binary)), custody.binary.sha256);
      const events = fs
        .readFileSync(custody.calls, "utf8")
        .trim()
        .split("\n")
        .map((line): unknown => JSON.parse(line));
      return verifyNuxtSourceBindingEvents(custody, events, transformedFixtures);
    },
  };
}

interface CompilerInput {
  filename: unknown;
  source: unknown;
}

/** The native compiler entrypoints the custody preload records. */
const compilerEntrypoints = new Set([
  "compileSfc",
  "compileSfcBatchWithResults",
  "compileSfcBatchForTargets",
]);

/**
 * Each target one recorded call compiled: its options, and its results in
 * input order. A multi-target batch compiles every input once per target; a
 * target's own fields override the call's options.
 */
function compilerTargets(
  entrypoint: unknown,
  args: unknown[],
  result: JsonRecord,
): { options: JsonRecord; outputs: unknown[] }[] {
  const options = args[1] == null ? {} : asRecord(args[1], "compiler options");
  if (entrypoint === "compileSfc") return [{ options, outputs: [result] }];
  if (entrypoint === "compileSfcBatchWithResults")
    return [{ options, outputs: asArray(result.results, "batch results") }];
  const targets = asArray(args[2], "compile targets");
  const results = asArray(result.targets, "target results");
  assert.equal(results.length, targets.length, "one result per compile target");
  return targets.map((target, index) => ({
    options: {
      ...options,
      ...Object.fromEntries(
        Object.entries(asRecord(target, "compile target")).filter(([, value]) => value != null),
      ),
    },
    outputs: asArray(at(results[index], "results"), "target batch results"),
  }));
}

function compilerInputs(entrypoint: unknown, args: unknown[]): CompilerInput[] {
  if (entrypoint === "compileSfc") return [{ filename: at(args, 1, "filename"), source: args[0] }];
  return asArray(args[0], "batch inputs").map((input) => ({
    filename: at(input, "path"),
    source: at(input, "source"),
  }));
}

export interface NormalizedNuxtCompilerCall {
  filename: string;
  source: string;
  options: JsonRecord;
  result: JsonRecord;
}

/** Flatten scalar and batch native custody calls into comparable per-file results. */
export function normalizeNuxtCompilerCall(value: unknown): NormalizedNuxtCompilerCall[] {
  const event = asRecord(value, "native event");
  assert.equal(event.kind, "call");
  assert.equal(event.outcome, "return");
  assert.ok(compilerEntrypoints.has(String(event.entrypoint)));
  const args = asArray(event.args, "event.args");
  const inputs = compilerInputs(event.entrypoint, args);
  const result = asRecord(event.result, "compiler result");
  return compilerTargets(event.entrypoint, args, result).flatMap(({ options, outputs }) => {
    const records = outputs.map((output) => asRecord(output, "batch result"));
    return inputs.map((input) => {
      const filename = asString(input.filename, "compiler filename");
      const source = asString(input.source, "compiler source");
      const matches =
        event.entrypoint === "compileSfc"
          ? records
          : records.filter((output) => output.path === filename);
      assert.equal(matches.length, 1, `retain one native result for ${filename}`);
      const comparable = { ...matches[0] };
      if (event.entrypoint !== "compileSfc") {
        delete comparable.path;
        delete comparable.scopeId;
      }
      return { filename, source, options, result: comparable };
    });
  });
}

export function verifyNuxtSourceBindingEvents(
  custody: SourceBindingCustody,
  events: readonly unknown[],
  transformedFixtures: readonly SourceFixture[] = [],
) {
  assert.equal(custody.schema, "vize.nuxt.source-binding");
  assert.equal(custody.version, 1);
  assert.match(custody.source.head, /^[a-f0-9]{40}$/);
  assert.match(custody.binary.sha256, /^[a-f0-9]{64}$/);
  assert.ok(events.length > 0, "no physical source-addon load was recorded");
  const loaded = new Set<number>();
  const compiled = new Set<string>();
  const transformed = new Set<string>();
  const backends = custody.backends ?? ["client", "ssr"];
  assert.ok(Array.isArray(backends) && backends.length > 0);
  assert.equal(new Set(backends).size, backends.length);
  for (const backend of backends) assert.ok(["client", "ssr"].includes(backend));
  assert.ok(custody.fixtures.length > 0, "no original fixture SFCs were retained");
  let calls = 0;
  for (const value of events) {
    const event = asRecord(value, "native event");
    assert.equal(event.sourceHead, custody.source.head);
    assert.equal(event.binary, custody.binary.path);
    assert.equal(event.sha256, custody.binary.sha256);
    const pid = event.pid;
    assert.ok(typeof pid === "number" && Number.isSafeInteger(pid) && pid > 0);
    if (event.kind === "load") loaded.add(pid);
    else {
      assert.equal(event.kind, "call");
      assert.ok(loaded.has(pid), "compiler call has no original process load");
      assert.ok(compilerEntrypoints.has(String(event.entrypoint)));
      assert.equal(event.outcome, "return", "source compiler threw during the fixture build");
      const args = asArray(event.args, "event.args");
      const result = asRecord(event.result, "compiler result");
      if (event.entrypoint !== "compileSfc") assert.ok(Array.isArray(args[0]));
      const inputs = compilerInputs(event.entrypoint, args);
      for (const { options, outputs } of compilerTargets(event.entrypoint, args, result)) {
        const backend = options.ssr === true ? "ssr" : "client";
        for (const input of inputs) {
          const original = custody.fixtures.find((fixture) => fixture.filename === input.filename);
          if (original) {
            if (input.source !== original.source) {
              const expected = transformedFixtures.find(
                (fixture) => fixture.filename === original.filename,
              );
              assert.ok(expected, "compiler input differs from original fixture bytes");
              assert.equal(input.source, expected.source, "unexpected host transform output");
              transformed.add(original.filename);
            }
            const results: unknown[] =
              event.entrypoint === "compileSfc"
                ? outputs
                : outputs.filter((entry: unknown) => at(entry, "path") === original.filename);
            assert.ok(
              Array.isArray(results) && results.length === 1,
              "missing original native result",
            );
            const native: unknown = results[0];
            assert.deepEqual(
              at(native, "errors"),
              [],
              "original fixture returned native compiler errors",
            );
            const code = at(native, "code");
            assert.ok(typeof code === "string", "native generated code must be a string");
            assert.ok(code.trim(), "original fixture returned no native generated code");
            compiled.add(`${backend}:${original.filename}`);
          }
        }
      }
      calls++;
    }
  }
  assert.ok(calls > 0, "fixture build never called the source SFC compiler");
  for (const fixture of transformedFixtures)
    assert.ok(
      transformed.has(fixture.filename),
      `source compiler missed host transform for ${fixture.filename}`,
    );
  for (const fixture of custody.fixtures)
    for (const backend of backends)
      assert.ok(
        compiled.has(`${backend}:${fixture.filename}`),
        `source compiler missed ${backend} original fixture ${fixture.filename}`,
      );
  return {
    source: custody.source,
    binary: custody.binary,
    profile: custody.profile,
    backends,
    calls,
    processes: loaded.size,
    fixtureTargets: [...compiled].sort((left, right) => (left < right ? -1 : Number(left > right))),
  };
}
