/** Retained actual7.0.2 metadata replay with synthetic authored bytes; no new native proof. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beginRetainedObservationCache } from "../../tools/benchmarks/scripts/tsrx-observation/cache-lifecycle.ts";
import { retainCacheSnapshot } from "../../tools/benchmarks/scripts/tsrx-observation/raw-cache-snapshot.ts";
import { corpusInventory } from "../../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { MINIMAL_OPTIONS } from "../../tools/benchmarks/scripts/tsrx-observation/control-source-context.ts";
import {
  object,
  packet,
  parseJson,
  sha,
} from "../../tools/benchmarks/scripts/tsrx-observation/native-context-protocol.ts";

export function nativeContextFixture(minimal = false) {
  const directory = fs.mkdtempSync(join(tmpdir(), "tsrx-native-context-control-"));
  const project = join(directory, "authored");
  fs.mkdirSync(join(project, "src"), { recursive: true });
  const lease = beginRetainedObservationCache(project, join(directory, "owner"));
  const generated = join(lease.cache.env.VIZE_CANON_CACHE_ROOT, "projects/frozen");
  const fixture = join(
    dirname(fileURLToPath(import.meta.url)),
    "fixtures/tsrx-observer/native-cache-7.0.2",
  );
  const manifest = object(parseJson(fs.readFileSync(join(fixture, "manifest.json"), "utf8")));
  assert(Array.isArray(manifest.members));
  for (const value of manifest.members) {
    const row = object(value);
    assert(typeof row.fixture === "string" && typeof row.original === "string");
    const data = fs.readFileSync(join(fixture, row.fixture));
    assert.equal(data.length, row.bytes);
    assert.equal(sha(data), row.sha256);
    if (row.role !== "clean" || row.original === "full-packet.json") continue;
    const target = join(generated, row.original);
    fs.mkdirSync(dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }
  const nativeFile = join(generated, ".vize-buildinfo/tsconfig.tsbuildinfo");
  const receiptFile = join(generated, ".vize-buildinfo/tsconfig.receipt.tsbuildinfo");
  const publicPacket = object(
    parseJson(fs.readFileSync(join(fixture, "clean/full-packet.json.raw"), "utf8")),
  );
  const files = minimal ? ["App.vue", "Child.vue"] : ["src/App.vue", "src/libs.ts"];
  if (minimal) {
    // Synthetic projection of the source-reviewed legacy plant envelope; actual native unchanged replay is separate.
    const config = object(parseJson(fs.readFileSync(join(generated, "tsconfig.json"), "utf8")));
    config.compilerOptions = {
      ...MINIMAL_OPTIONS,
      jsx: "preserve",
      noUncheckedSideEffectImports: false,
    };
    assert(Array.isArray(config.files));
    config.files = config.files.map((file: unknown) => {
      assert(typeof file === "string");
      return file.replace("src/App.vue.ts", "App.vue.ts").replace("src/libs.ts", "Child.vue.ts");
    });
    fs.writeFileSync(join(generated, "tsconfig.json"), JSON.stringify(config));
    const native = object(parseJson(fs.readFileSync(nativeFile, "utf8")));
    object(native.options).esModuleInterop = true;
    assert(Array.isArray(native.fileNames));
    native.fileNames = native.fileNames.map((file: unknown) => {
      assert(typeof file === "string");
      return file.replace("src/App.vue.ts", "App.vue.ts").replace("src/libs.ts", "Child.vue.ts");
    });
    fs.writeFileSync(nativeFile, JSON.stringify(native));
    assert(Array.isArray(publicPacket.programs));
    object(publicPacket.programs[0]).compilerOptions = MINIMAL_OPTIONS;
    object(publicPacket.programs[0]).files = files;
    assert(Array.isArray(publicPacket.files));
    publicPacket.files = publicPacket.files.map((row, index) => ({
      ...object(row),
      file: files[index],
    }));
    for (const [oldName, newName] of [
      ["src/App.vue.ts", "App.vue.ts"],
      ["src/libs.ts", "Child.vue.ts"],
    ])
      fs.renameSync(join(generated, oldName!), join(generated, newName!));
  }
  fs.writeFileSync(join(project, files[0]!), "<!-- synthetic authored replay control -->\n");
  fs.writeFileSync(join(project, files[1]!), "export const synthetic = 1;\n");
  const program = object((publicPacket.programs as unknown[])[0]);
  fs.writeFileSync(
    join(project, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: program.compilerOptions,
      ...(minimal
        ? { vueCompilerOptions: { strictTemplates: true }, include: ["**/*.vue", "**/*.ts"] }
        : {}),
    }),
  );
  const actual = packet(JSON.stringify(publicPacket), files);
  const context = {
    project,
    packet: actual,
    workload: {
      inputInventory: corpusInventory(project).files,
      expectedCheckedFiles: files,
      expectedPrograms: structuredClone(actual.programs),
      expectedErrorCounts: { base: null, head: null },
      expectedDiagnosticStrings: { base: null, head: null },
    },
  };
  return {
    directory,
    project,
    generated,
    lease,
    nativeFile,
    receiptFile,
    context,
    snapshot() {
      return retainCacheSnapshot(lease.cache, join(directory, "snapshot"));
    },
    cleanup() {
      fs.rmSync(lease.cache.root, { recursive: true, force: true });
      fs.rmSync(directory, { recursive: true, force: true });
    },
  };
}
