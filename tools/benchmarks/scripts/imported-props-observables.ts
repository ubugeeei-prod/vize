import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { BatchOptions, FileInput, FileResult, NativeApi } from "./imported-props-types.ts";

type Api = "results" | "targets";
type Mode = "ordinary" | "dependency-throw" | "array-throw" | "reentrant";
type Native = Pick<NativeApi, "compileSfcBatchWithResults" | "compileSfcBatchForTargets">;
type Packet = ReturnType<Native["compileSfcBatchWithResults"]>;
const options: BatchOptions = { includeSourceMap: true, inlineTemplate: true, isProd: true };

function call(native: Native, api: Api, files: FileInput[]): Packet[] {
  return api === "results"
    ? [native.compileSfcBatchWithResults(files, options)]
    : native.compileSfcBatchForTargets(files, options, [{ ssr: false }, { ssr: true }]).targets;
}

function stable(packets: Packet[]) {
  return packets.map(({ timeMs, ...packet }) => {
    void timeMs;
    return packet;
  });
}

function name(file: string): string {
  return path.basename(file);
}

function expected(packets: Packet[], nested?: Packet[]): string {
  let trace = "";
  let entered = false;
  for (const packet of packets) {
    for (const [index, row] of packet.results.entries()) {
      if (Object.hasOwn(row, "map")) trace += `map:${name(row.path)}\n`;
      if (Object.hasOwn(row, "dependencies")) {
        trace += `dependencies:${name(row.path)}\n`;
        if (nested && !entered) {
          entered = true;
          trace += expected(nested);
        }
      }
      trace += `insert${index}:${name(row.path)}\n`;
    }
  }
  return trace;
}

/** Execute before measurements, in a different process so cold stays cold. */
export function observableOrder(native: Native, files: FileInput[], inner: FileInput) {
  assert.equal(files.length, 2);
  const known = new Set([...files.map((file) => file.path), inner.path]);
  const ordinaryInner = call(native, "results", [inner]);
  const controls: Record<string, unknown> = {};
  for (const api of ["results", "targets"] as const) {
    const ordinary = call(native, api, files);
    assert.equal(ordinary.length, api === "results" ? 1 : 2);
    for (const packet of ordinary) {
      assert.equal(packet.results.length, files.length);
      assert.equal(Object.getPrototypeOf(packet), Object.prototype);
      for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(packet))) {
        assert.equal(descriptor.enumerable, true);
        assert.equal(descriptor.configurable, true);
        assert.equal(descriptor.writable, true);
      }
    }
    for (const row of ordinary.at(0)?.results ?? []) {
      assert.equal(typeof row.map, "string");
      assert((row.dependencies?.length ?? 0) > 0);
    }
    for (const mode of ["ordinary", "dependency-throw", "array-throw", "reentrant"] as const) {
      const captured = capture(native, api, mode, files, inner, known);
      let trace = expected(ordinary, mode === "reentrant" ? ordinaryInner : undefined);
      if (mode === "dependency-throw") {
        const end = trace.indexOf("\n", trace.indexOf("dependencies:")) + 1;
        trace = trace.slice(0, end);
      }
      if (mode === "array-throw") {
        const end = trace.indexOf("\n", trace.indexOf("insert0:")) + 1;
        trace = trace.slice(0, end);
      }
      assert.equal(
        captured.trace,
        trace,
        `${api}/${mode}: preserve field and array insertion order`,
      );
      if (mode.endsWith("throw")) {
        assert.equal(captured.threwSentinel, true, `${api}/${mode}: preserve the thrown object`);
        assert.equal(captured.packets, undefined, "no partial packet may escape a setter throw");
      } else {
        assert(captured.packets);
        assert.deepEqual(stable(captured.packets), stable(ordinary));
        if (mode === "reentrant") {
          assert(captured.nested);
          assert.deepEqual(stable(captured.nested), stable(ordinaryInner));
          assert.notEqual(
            captured.packets.at(0)?.results.at(0)?.dependencies,
            captured.nested.at(0)?.results.at(0)?.dependencies,
          );
        }
      }
      controls[`${api}/${mode}`] = { trace, threwSentinel: captured.threwSentinel };
    }
    controls[`${api}/outputs`] = stable(ordinary);
  }
  return controls;
}

function capture(
  native: Native,
  api: Api,
  mode: Mode,
  files: FileInput[],
  inner: FileInput,
  known: Set<string>,
) {
  let trace = "";
  let entered = false;
  let nested: Packet[] | undefined;
  let packets: Packet[] | undefined;
  let threwSentinel = false;
  const sentinel = new Error("native observable-order setter control");
  const properties: [object, string][] = [
    [Object.prototype, "map"],
    [Object.prototype, "dependencies"],
    [Array.prototype, "0"],
    [Array.prototype, "1"],
  ];
  const originals = properties.map(([target, key]) => {
    return { target, key, descriptor: Object.getOwnPropertyDescriptor(target, key) };
  });
  const own = (receiver: object, key: string, value: unknown) =>
    Object.defineProperty(receiver, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  try {
    for (const field of ["map", "dependencies"]) {
      Object.defineProperty(Object.prototype, field, {
        configurable: true,
        set(this: FileResult, value: unknown) {
          if (known.has(this.path)) {
            trace += `${field}:${name(this.path)}\n`;
            if (field === "dependencies") {
              if (mode === "dependency-throw") throw sentinel;
              if (mode === "reentrant" && !entered) {
                entered = true;
                nested = call(native, "results", [inner]);
              }
            }
          }
          own(this, field, value);
        },
      });
    }
    for (const index of ["0", "1"]) {
      Object.defineProperty(Array.prototype, index, {
        configurable: true,
        set(this: unknown[], value: unknown) {
          const file =
            value && typeof value === "object"
              ? (Object.getOwnPropertyDescriptor(value, "path")?.value as unknown)
              : undefined;
          if (typeof file === "string" && known.has(file)) {
            trace += `insert${index}:${name(file)}\n`;
            if (mode === "array-throw") throw sentinel;
          }
          own(this, index, value);
        },
      });
    }
    try {
      packets = call(native, api, files);
    } catch (error) {
      if (error !== sentinel) throw error;
      threwSentinel = true;
    }
  } finally {
    for (const { target, key, descriptor } of originals) {
      if (descriptor) Object.defineProperty(target, key, descriptor);
      else Reflect.deleteProperty(target, key);
    }
  }
  return { trace, packets, nested, threwSentinel };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [binding, root, destination] = process.argv.slice(2);
  assert(binding && root && destination);
  const source =
    '<script setup lang="ts">import type { Props } from "./props"; const props = defineProps<Props>()</script><template><div>{{ props.label }}</div></template>';
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(
    path.join(root, "tsconfig.json"),
    '{"compilerOptions":{"moduleResolution":"bundler","strict":true}}\n',
  );
  fs.writeFileSync(path.join(root, "props.ts"), "export interface Props { label: string }\n");
  const files = ["Alpha.vue", "Beta.vue", "Reentrant.vue"].map((file) => ({
    path: path.join(root, file),
    source,
  }));
  for (const file of files) fs.writeFileSync(file.path, file.source);
  const inner = files.at(2);
  assert(inner);
  const native = createRequire(import.meta.url)(path.resolve(binding)) as NativeApi;
  const controls = observableOrder(native, files.slice(0, 2), inner);
  fs.writeFileSync(
    destination,
    JSON.stringify(
      {
        bindingSha256: createHash("sha256").update(fs.readFileSync(binding)).digest("hex"),
        buildToken: native.getNativeBuildToken(),
        controls,
      },
      null,
      2,
    ) + "\n",
  );
}
