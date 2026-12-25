/** One fresh process and one global Rayon pool; explicit per-call pools are excluded. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { compatibility } from "./imported-props-compat.ts";
import type { BinaryLike } from "node:crypto";
import type {
  NativeApi,
  MeasureApi,
  Measurement,
  FileInput,
  FileResult,
  ExpectedDependencies,
  OutputFingerprint,
  FreshnessApi,
  PrototypeApi,
  EditApi,
  NativePhase,
  VuePhase,
} from "./imported-props-types.ts";
import type * as VueCompiler from "@vue/compiler-sfc";

const hash = (value: BinaryLike): string => createHash("sha256").update(value).digest("hex");

function assertNativeApi(value: unknown): asserts value is NativeApi {
  assert(value !== null && typeof value === "object");
  for (const name of [
    "beginTypeResolutionBatch",
    "compileSfcBatchWithResults",
    "compileSfcBatchForTargets",
    "getNativeBuildToken",
  ] as const) {
    assert(name in value && typeof Reflect.get(value, name) === "function");
  }
}

/** The timed section includes argument and result conversion and window retirement. */
export function measureNative<Row>(
  native: MeasureApi<Row>,
  files: FileInput[],
  chunkSize: number,
): Measurement<Row> {
  const packets: Row[][] = [];
  let calls = 0;
  let nativeCoreMs = 0;
  const startNs = process.hrtime.bigint();
  const startCpu = process.cpuUsage();
  const start = performance.now();
  const window = native.beginTypeResolutionBatch();
  try {
    for (const ssr of [false, true, false]) {
      const results: Row[] = [];
      for (let offset = 0; offset < files.length; offset += chunkSize) {
        const packet = native.compileSfcBatchWithResults(files.slice(offset, offset + chunkSize), {
          ssr,
          inlineTemplate: true,
          isProd: true,
          vueVersion: "3",
          includeSourceMap: true,
        });
        calls++;
        assert(Number.isFinite(packet.timeMs) && packet.timeMs >= 0);
        nativeCoreMs += packet.timeMs;
        assert.equal(packet.failedCount, 0);
        assert.equal(packet.successCount, Math.min(chunkSize, files.length - offset));
        results.push(...packet.results);
      }
      packets.push(results);
    }
  } finally {
    window.close();
  }
  const wallMs = performance.now() - start;
  const cpu = process.cpuUsage(startCpu);
  const endNs = process.hrtime.bigint();
  return {
    startNs: startNs.toString(),
    endNs: endNs.toString(),
    wallMs,
    cpuMs: (cpu.user + cpu.system) / 1000,
    calls,
    nativeCoreMs,
    packets,
    rssBytes: process.memoryUsage().rss,
    maxRssKiB: process.resourceUsage().maxRSS,
  };
}

/**
 * A dev edit: the first component, its text changed each time, compiled
 * alone for both targets as a hot update compiles it, with no window held.
 * Every imported type file is checked again by each call.
 */
export function measureEdits(native: EditApi, file: FileInput, edits: number): number[] {
  const wallMs: number[] = [];
  const options = { inlineTemplate: true, isProd: false, vueVersion: "3", includeSourceMap: true };
  for (let edit = 0; edit < edits; edit++) {
    const source = `${file.source}\n<!-- edit ${edit} -->\n`;
    const start = performance.now();
    const result = native.compileSfcBatchForTargets([{ path: file.path, source }], options, [
      { ssr: false },
      { ssr: true },
    ]);
    wallMs.push(performance.now() - start);
    for (const target of result.targets) {
      assert.equal(target.failedCount, 0);
      assert.deepEqual(target.results.at(0)?.errors, []);
    }
  }
  return wallMs;
}

function validate(
  packets: FileResult[][],
  files: FileInput[],
  expectedDependencies: ExpectedDependencies,
): OutputFingerprint {
  const complete = createHash("sha256");
  assert.equal(packets.length, 3);
  for (const results of packets) {
    assert.equal(results.length, files.length);
    for (const [index, result] of results.entries()) {
      assert.equal(result.path, files.at(index)?.path);
      assert.deepEqual(result.errors, []);
      assert.deepEqual(result.warnings, []);
      assert.equal(typeof result.code, "string");
      assert(result.code.length > 0);
      assert(result.map, "real generated source maps must be present");
      const expected = Array.isArray(expectedDependencies)
        ? expectedDependencies
        : expectedDependencies[result.path];
      assert(Array.isArray(expected), `missing dependency oracle for ${result.path}`);
      assert.deepEqual(result.dependencies ?? [], expected);
      complete.update(JSON.stringify(result));
      complete.update("\n");
    }
    arrayIsolation(results);
  }
  // Retain the complete first component and hash every complete result, including
  // dependency names, diagnostics and maps. No payload is dropped for measurement.
  return {
    sha256: complete.digest("hex"),
    first: packets.map((results) => {
      const first = results.at(0);
      assert(first);
      return first;
    }),
    files: packets.map((results) =>
      results.map((result) => ({
        path: result.path,
        sha256: hash(JSON.stringify(result)),
      })),
    ),
  };
}

/** Sharing immutable string values must never alias a caller's mutable arrays. */
export function arrayIsolation(results: Pick<FileResult, "dependencies">[]): void {
  const [left, right] = results
    .map((result) => result.dependencies)
    .filter((paths): paths is string[] => Array.isArray(paths));
  if (!left || !right) return;
  assert.notEqual(left, right);
  assert.equal(Object.getPrototypeOf(left), Array.prototype);
  assert(left.every((value) => typeof value === "string"));
  const original = [...left];
  const retained = [...right];
  left[0] = "dependency-mutation-control";
  left.push("additional-dependency-control");
  assert.deepEqual(right, retained);
  left.splice(0, left.length, ...original);
}

export function targetParity(native: NativeApi, files: FileInput[]) {
  const input = files.slice(0, 2);
  const options = { inlineTemplate: true, isProd: true, vueVersion: "3", includeSourceMap: true };
  const combined = native.compileSfcBatchForTargets(input, options, [
    { ssr: false },
    { ssr: true },
  ]);
  assert.equal(combined.targets.length, 2);
  assert.equal(combined.dependenciesShared.length, input.length);
  const firstCombined = combined.targets.at(0);
  assert(firstCombined);
  arrayIsolation(firstCombined.results);
  const restored = structuredClone(combined);
  for (const [index, target] of restored.targets.entries()) {
    const separate = native.compileSfcBatchWithResults(input, { ...options, ssr: index === 1 });
    assert.equal(target.successCount, separate.successCount);
    assert.equal(target.failedCount, separate.failedCount);
    for (const [file, shared] of restored.dependenciesShared.entries()) {
      if (shared && index > 0) {
        const row = target.results.at(file);
        const paths = restored.targets.at(0)?.results.at(file)?.dependencies;
        assert(row && paths);
        assert.equal(row.dependencies, undefined);
        row.dependencies = [...paths];
      }
    }
    assert.deepEqual(target.results, separate.results);
  }
  return {
    sha256: hash(JSON.stringify(restored.targets.map((target) => target.results))),
    combined,
  };
}

export function prototypeIsolation(native: PrototypeApi, files: FileInput[]) {
  let intercepted = 0;
  assert.equal(Object.getOwnPropertyDescriptor(Object.prototype, "packet"), undefined);
  Object.defineProperty(Object.prototype, "packet", {
    configurable: true,
    set() {
      intercepted++;
      throw new Error("inherited packet setter must remain unobserved");
    },
  });
  try {
    const input = files.slice(0, 2);
    native.compileSfcBatchWithResults(input, { isProd: true });
    native.compileSfcBatchForTargets(input, { isProd: true }, [{ ssr: false }, { ssr: true }]);
  } finally {
    Reflect.deleteProperty(Object.prototype, "packet");
  }
  assert.equal(intercepted, 0);
  return { intercepted };
}

export function freshness(native: FreshnessApi, root: string) {
  const filename = path.join(root, "freshness.vue");
  const source =
    '<script setup lang="ts">import type { Model0 } from "./src/models/Model0"; defineProps<Model0>();</script><template><div /></template>';
  const file = path.join(root, "src/models/Model0.ts");
  const original = fs.readFileSync(file, "utf8");
  const originalStamp = fs.statSync(file);
  // Normalize to an exactly representable second before the first compile.
  // Passing a Date back to utimes would discard submillisecond precision and
  // could make a metadata-only cache observe a different timestamp.
  const second = Math.floor(originalStamp.mtimeMs / 1000);
  fs.utimesSync(file, second, second);
  const stamp = fs.statSync(file, { bigint: true });
  const compile = () => {
    const window = native.beginTypeResolutionBatch();
    try {
      const result = native.compileSfcBatchWithResults([{ path: filename, source }], {
        mode: "function",
        vueVersion: "3",
      }).results[0];
      assert(result);
      assert.deepEqual(result.errors, []);
      return result;
    } finally {
      window.close();
    }
  };
  const before = compile();
  assert.match(before.code, /field0:\s*\{\s*type:\s*String/u);
  const changed = original.replace("string", "number");
  assert.notEqual(changed, original);
  assert.equal(Buffer.byteLength(changed), Buffer.byteLength(original));
  fs.writeFileSync(file, changed);
  fs.utimesSync(file, second, second);
  const editedStamp = fs.statSync(file, { bigint: true });
  assert.equal(editedStamp.mtimeNs, stamp.mtimeNs, "the edit retains the exact timestamp");
  assert.equal(editedStamp.size, stamp.size);
  const after = compile();
  assert.match(after.code, /field0:\s*\{\s*type:\s*Number/u);
  fs.renameSync(path.join(root, "src/models"), path.join(root, "src/retired-models"));
  fs.mkdirSync(path.join(root, "src/models"));
  fs.writeFileSync(file, original.replace("string", "boolean"));
  const remounted = compile();
  assert.match(remounted.code, /field0:\s*\{\s*type:\s*Boolean/u);
  fs.rmSync(path.join(root, "src/models"), { recursive: true });
  fs.renameSync(path.join(root, "src/retired-models"), path.join(root, "src/models"));
  fs.writeFileSync(file, original);
  fs.utimesSync(file, originalStamp.atime, originalStamp.mtime);
  return {
    before,
    after,
    remounted,
    sameLength: true,
    restoredMtimeNs: stamp.mtimeNs.toString(),
    editedMtimeNs: editedStamp.mtimeNs.toString(),
  };
}

function measureVue(compiler: typeof VueCompiler, files: FileInput[]): VuePhase {
  const products = [];
  const startCpu = process.cpuUsage();
  const start = performance.now();
  for (const ssr of [false, true, false]) {
    const results = [];
    for (const file of files) {
      const parsed = compiler.parse(file.source, { filename: file.path, sourceMap: true });
      assert.deepEqual(parsed.errors, []);
      const script = compiler.compileScript(parsed.descriptor, {
        id: "benchmark",
        isProd: true,
        sourceMap: true,
        inlineTemplate: true,
        templateOptions: { ssr },
      });
      results.push({ code: script.content, map: script.map });
    }
    products.push(results);
  }
  const wallMs = performance.now() - start;
  const cpu = process.cpuUsage(startCpu);
  return { wallMs, cpuMs: (cpu.user + cpu.system) / 1000, sha256: hash(JSON.stringify(products)) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [kind, provider, fixture, chunk, output, edits = "0"] = process.argv.slice(2);
  assert(kind && provider && fixture && chunk && output);
  const files = fs
    .readdirSync(path.join(fixture, "src/components"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".vue"))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort()
    .map((filename) => {
      return { path: filename, source: fs.readFileSync(filename, "utf8") };
    });
  assert.equal(files.length, 1000);
  const require = createRequire(import.meta.url);
  if (kind === "vue") {
    const compiler = require(
      path.join(provider, "node_modules/@vue/compiler-sfc"),
    ) as typeof VueCompiler;
    compiler.registerTS(
      () =>
        require(path.join(provider, "node_modules/typescript")) as ReturnType<
          Parameters<typeof VueCompiler.registerTS>[0]
        >,
    );
    fs.writeFileSync(
      output,
      JSON.stringify({ cold: measureVue(compiler, files), warm: measureVue(compiler, files) }),
    );
  } else {
    assert.equal(kind, "native");
    const native: unknown = require(provider);
    assertNativeApi(native);
    const expectedDependencies = JSON.parse(
      fs.readFileSync(path.join(fixture, "dependencies.json"), "utf8"),
    ) as ExpectedDependencies;
    const phases: Partial<Record<"cold" | "warm", NativePhase>> = {};
    for (const phase of ["cold", "warm"] as const) {
      const measured = measureNative(native, files, Number(chunk));
      phases[phase] = {
        ...measured,
        packets: undefined,
        output: validate(measured.packets, files, expectedDependencies),
      };
    }
    assert(phases.cold && phases.warm);
    assert.equal(phases.cold.output.sha256, phases.warm.output.sha256);
    const edited = files.at(0);
    assert(edited);
    const editWallMs = measureEdits(native, edited, Number(edits));
    fs.writeFileSync(
      output,
      JSON.stringify({
        bindingSha256: hash(fs.readFileSync(provider)),
        buildToken: native.getNativeBuildToken(),
        threads: process.env.RAYON_NUM_THREADS,
        ...phases,
        editWallMs,
        targetParity: targetParity(native, files),
        prototypeIsolation: prototypeIsolation(native, files),
        compatibility: compatibility(native, fixture),
        freshness: freshness(native, fixture),
      }),
    );
  }
}
