/** Closed source-defined facade context for the unchanged four historical cases.
 * This is not evidence that historical CI used the facade, or a real Vue oracle.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { readPinnedArtifact, sha256 } from "./harness.mjs";
import type { Artifact, TypecheckerCase } from "./typechecker.ts";

export const libraryProviderPack = "library-generic-props-fallback-13021";
export const libraryProviderTest =
  "library_generic_props_fallback::old_library_generic_props_follow_the_unknown_props_policy";
const historical = {
  path: `${libraryProviderPack}/cases.json`,
  sha256: "c749f3fbc0a338e6f72a12b5686547962e8e7cd68a9d653626c63543b7a10bb6",
};
const reference = {
  path: `${libraryProviderPack}/historical-provider/context.json`,
  sha256: "88102d0fd339e7d74101eb5795542c7fc08cf10418b80c4481e480cd462a8a51",
};
const cases = [
  "loose-fallthrough-valid",
  "declared-generic-prop-stays-inferred",
  "reported-default-loose",
  "reported-strict",
];
// The context document cannot grant new paths or replace the eight source images.
const files = [
  ["vue/package.json", 45, "a5f9083db5d369ace07dda95920a7ec1e4cde21e6fbda31fa8cfe1b80e131881"],
  ["vue/index.d.ts", 34, "b4602cbb11eccb755460d625d1d41e99c9f500b3e0b4fe6413c78f0d76a470ac"],
  ["vue/jsx-runtime.d.ts", 690, "0ccb288c891da71baed5a2f270270eafb9267558eec4c76e8670d4919fe145b9"],
  ["vue/jsx.d.ts", 449, "91aed3b0c96da34adfb39f5365d65f04c7697c0c79a5397631f596fb65ad69a3"],
  [
    "@vue/runtime-dom/package.json",
    58,
    "543156f9c8e4492a749138d9a1312b77cbfca4a7d9e9673f4b1327ad2072d795",
  ],
  [
    "@vue/runtime-dom/index.d.ts",
    6635,
    "1d29eb7f22210f9cabb5593306e0f5acec66845e3687c8c59a607138468e1765",
  ],
  [
    "@vue/runtime-core/package.json",
    59,
    "bd10b0442ea1e89bb77305f0b16a19d46fbbfc8083bb340474b4668746cd2097",
  ],
  [
    "@vue/runtime-core/index.d.ts",
    41,
    "ee6e709463e780f31c5d5161cf979794443d0401aae10b304c47b5b051e4055a",
  ],
] as const;

export type LibraryProviderContext = {
  kind: "source-defined fixture facade";
  reference: Artifact;
  files: { file: string; bytes: number; sha256: string }[];
};
export type LibraryProviderObservation = LibraryProviderContext & {
  mirrorRoot: string;
  mirrorFiles: LibraryProviderContext["files"];
};
type Fixture = Pick<TypecheckerCase, "pack" | "test" | "case" | "packReference">;

export function bindLibraryProvider<T extends Fixture>(
  root: string,
  fixture: T,
): T & {
  providerContext?: LibraryProviderContext;
} {
  if (fixture.pack !== libraryProviderPack) {
    assert(!Object.hasOwn(fixture, "providerContext"), "other packs retain their own providers");
    return fixture;
  }
  assert.equal(fixture.test, libraryProviderTest);
  assert.deepEqual(fixture.packReference, historical);
  assert(cases.includes(fixture.case), "only the four immutable cases use the facade");
  const manifest: unknown = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  assert(manifest && typeof manifest === "object" && "cases" in manifest);
  assert(Array.isArray(manifest.cases));
  const authored = manifest.cases.filter(
    (item: unknown) =>
      item && typeof item === "object" && "pack" in item && item.pack === libraryProviderPack,
  );
  assert.equal(
    sha256(Buffer.from(JSON.stringify(authored))),
    "f92827a982533b179d91496d43b245002c1c56ea7aa64e7ed79fcf16b17e1182",
    "the original four manifest records remain unchanged",
  );
  for (const record of authored) {
    assert(record && typeof record === "object" && "inputs" in record);
    assert(Array.isArray(record.inputs));
    for (const input of record.inputs as unknown[]) {
      assert(input && typeof input === "object" && "path" in input && "sha256" in input);
      assert.equal(typeof input.path, "string");
      assert.equal(typeof input.sha256, "string");
      readPinnedArtifact(root, { path: input.path as string, sha256: input.sha256 as string });
    }
  }
  readPinnedArtifact(root, historical);
  const context: unknown = JSON.parse(readPinnedArtifact(root, reference).toString("utf8"));
  assert(context && typeof context === "object" && "files" in context);
  assert(Array.isArray(context.files));
  assert.deepEqual(
    context.files.map((entry: unknown) => {
      assert(entry && typeof entry === "object");
      assert("file" in entry && "source" in entry && "bytes" in entry && "sha256" in entry);
      return [entry.file, entry.source, entry.bytes, entry.sha256];
    }),
    files.map(([file, bytes, digest]) => [
      `node_modules/${file}`,
      `historical-provider/${file}.txt`,
      bytes,
      digest,
    ]),
  );
  const observed = files.map(([file, size, digest]) => {
    const source = `${libraryProviderPack}/historical-provider/${file}.txt`;
    assert(fs.lstatSync(path.join(root, source)).isFile(), "provider image must be a regular file");
    const bytes = readPinnedArtifact(root, { path: source, sha256: digest });
    assert.equal(bytes.length, size);
    return { file: `node_modules/${file}`, bytes: bytes.length, sha256: sha256(bytes) };
  });
  return {
    ...fixture,
    providerContext: {
      kind: "source-defined fixture facade",
      reference: { ...reference },
      files: observed,
    },
  };
}

export function validateLibraryProviderObservation(
  planned: { pack: string; providerContext?: LibraryProviderContext },
  observed: { providerContext?: unknown },
): void {
  if (planned.pack === libraryProviderPack) {
    assert(planned.providerContext, "historical cases require pinned provider context");
    const proof = observed.providerContext;
    assert(proof && typeof proof === "object");
    assert.deepEqual(Object.keys(proof).sort(), [
      "files",
      "kind",
      "mirrorFiles",
      "mirrorRoot",
      "reference",
    ]);
    assert("mirrorRoot" in proof && typeof proof.mirrorRoot === "string");
    const paths = /^[A-Za-z]:[\\/]|^\\\\/.test(proof.mirrorRoot) ? path.win32 : path;
    assert(paths.isAbsolute(proof.mirrorRoot), "the actual native mirror root must be absolute");
    assert("mirrorFiles" in proof);
    const { mirrorRoot: _root, mirrorFiles, ...project } = proof;
    assert.deepEqual(
      project,
      planned.providerContext,
      "capture must hash all actual provider files after native checking",
    );
    assert.deepEqual(
      mirrorFiles,
      planned.providerContext.files,
      "capture must separately hash all eight effective native mirror paths",
    );
  } else {
    assert(!Object.hasOwn(observed, "providerContext"), "other packs cannot inherit the facade");
  }
}
