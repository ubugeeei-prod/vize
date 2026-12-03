/** Retained root-source context required before an omitted clean semantic array is admitted. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  array,
  fatalUtf8,
  number,
  object,
  packet,
  parseJson,
  sha,
  string,
  strings,
} from "./native-context-protocol.ts";
import type { Packet, Workload } from "./native-context-protocol.ts";
import type { NativeBuildInfo, RetainedCacheFile } from "./native-checked-cache.ts";

export interface NativeCheckContext {
  project: string;
  packet: Packet;
  workload: Workload;
}
function rootIds(raw: unknown, count: number): number[] {
  const ids = array(raw).flatMap((row) => {
    if (!Array.isArray(row)) return [number(row)];
    assert.equal(row.length, 2, "native root range requires two bounds");
    const first = number(row[0]),
      last = number(row[1]);
    assert.ok(first > 0 && last >= first && last <= count, "invalid native root range");
    return Array.from({ length: last - first + 1 }, (_, index) => first + index);
  });
  assert.ok(ids.length > 0 && ids.every((id) => id > 0 && id <= count));
  assert.equal(new Set(ids).size, ids.length, "duplicate native root ID");
  return ids;
}
export function verifyNativeSourceContext(
  entry: RetainedCacheFile,
  program: NativeBuildInfo,
  inputs: RetainedCacheFile[],
  context: NativeCheckContext,
): unknown {
  const actual = packet(
    JSON.stringify(context.packet),
    context.workload.expectedCheckedFiles,
    context.workload.expectedPrograms,
  );
  if (program.semanticState.kind === "unchanged-clean")
    assert.equal(
      actual.errorCount,
      0,
      "clean native record cannot establish a public error packet",
    );
  for (const expected of context.workload.inputInventory) {
    const file = path.resolve(context.project, expected.path);
    assert.ok(file.startsWith(path.resolve(context.project) + path.sep));
    assert.ok(fs.lstatSync(file).isFile(), "authored input must be a regular file");
    const data = fs.readFileSync(file);
    assert.equal(data.length, expected.bytes);
    assert.equal(sha(data), expected.sha256, "authored input changed");
  }
  assert.equal(
    path.basename(path.dirname(entry.original)),
    ".vize-buildinfo",
    "actual generated program root required",
  );
  const generated = path.dirname(path.dirname(entry.original));
  const read = (file: string): RetainedCacheFile => {
    const rows = inputs.filter((input) => input.original === file);
    assert.equal(rows.length, 1, "retained generated config/root source required");
    const row = rows[0]!,
      copy = fs.readFileSync(row.retained);
    assert.equal(copy.length, row.bytes);
    assert.equal(sha(copy), row.sha256);
    assert.deepEqual(copy, row.data);
    return row;
  };
  const configEntry = read(path.join(generated, "tsconfig.json"));
  const config = object(parseJson(fatalUtf8(configEntry.data))),
    options = object(config.compilerOptions);
  const publicOptions = actual.programs[0]!.compilerOptions;
  for (const [name, value] of Object.entries(publicOptions))
    assert.deepEqual(options[name], value, `generated option changed: ${name}`);
  const expectedOptions: Record<string, unknown> = {
    ...publicOptions,
    noUncheckedSideEffectImports: false,
  };
  if (options.jsx !== undefined) Object.assign(expectedOptions, { jsx: "preserve" });
  assert.deepEqual(options, expectedOptions, "unreviewed generated compiler options");
  assert.ok(options.noCheck === undefined || options.noCheck === false);
  assert.equal(options.noEmit, true);
  assert.equal(options.strict, true);
  assert.equal(object(program.raw.options).strict, true);
  const nativeOptions = object(program.raw.options);
  assert.equal(options.target, "ESNext");
  assert.equal(options.module, "ESNext");
  assert.ok(options.jsx === undefined || options.jsx === "preserve");
  assert.deepEqual(
    nativeOptions,
    {
      ...(options.jsx === "preserve" ? { jsx: 1 } : {}),
      // Pinned7.0.2 declscompiler.go:798-806 marks this option AffectsBuildInfo;
      // lib:350-362 and isolatedModules:486-492 do not. The plant envelope is
      // frozen separately; this is not a general compiler-option normalizer.
      ...(publicOptions.esModuleInterop === true ? { esModuleInterop: true } : {}),
      module: 99,
      noUncheckedSideEffectImports: false,
      skipLibCheck: options.skipLibCheck,
      strict: true,
      target: 99,
      tsBuildInfoFile: "./tsconfig.tsbuildinfo",
    },
    "unreviewed native compiler options",
  );
  const files = strings(config.files).map((file) => path.resolve(generated, file));
  assert.ok(files.length > 0 && files.every((file) => file.startsWith(generated + path.sep)));
  assert.equal(new Set(files).size, files.length);
  const ids = rootIds(program.raw.root, program.fileNames.length);
  const roots = ids.map((id) => {
    const file = path.resolve(path.dirname(entry.original), program.fileNames[id - 1]!);
    const source = read(file),
      info = program.fileInfos[id - 1];
    const version = typeof info === "string" ? info : string(object(info).version);
    return {
      file,
      sourceSha256: source.sha256,
      bytes: source.bytes,
      nativeVersion: version,
      nativeVersionRecomputed: false,
      rawFileInfo: info,
    };
  });
  assert.deepEqual(
    roots.map((root) => root.file).sort(),
    [...files].sort(),
    "native roots differ from complete generated config",
  );
  const publishedRoots = actual.files.map(({ file }) =>
    path.join(generated, file.endsWith(".vue") ? file + ".ts" : file),
  );
  for (const file of publishedRoots)
    assert.ok(files.includes(file), "public source omitted from native roots");
  return {
    publicPacket: actual,
    authoredInputs: context.workload.inputInventory,
    config: { path: configEntry.original, sha256: configEntry.sha256, raw: config },
    roots,
  };
}
