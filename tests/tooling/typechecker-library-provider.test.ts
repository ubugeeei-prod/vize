import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  bindLibraryProvider,
  libraryProviderPack,
  libraryProviderTest,
  validateLibraryProviderObservation,
} from "../differential/typechecker-library-provider.ts";
import { loadTypecheckerManifest } from "../differential/typechecker.ts";
import { sha256 } from "../differential/harness.mjs";
import { syntheticLibraryProvider } from "./support/typechecker-library-provider-fixture.ts";

const root = fileURLToPath(new URL("../_fixtures/differential/typechecker/", import.meta.url));
const caseIds = [
  "loose-fallthrough-valid",
  "declared-generic-prop-stays-inferred",
  "reported-default-loose",
  "reported-strict",
];
function fixture(caseId = caseIds[0]) {
  return {
    pack: libraryProviderPack,
    test: libraryProviderTest,
    case: caseId,
    packReference: {
      path: `${libraryProviderPack}/cases.json`,
      sha256: "c749f3fbc0a338e6f72a12b5686547962e8e7cd68a9d653626c63543b7a10bb6",
    },
  };
}
function sandbox(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-library-provider-"));
  fs.copyFileSync(path.join(root, "manifest.json"), path.join(directory, "manifest.json"));
  fs.cpSync(path.join(root, libraryProviderPack), path.join(directory, libraryProviderPack), {
    recursive: true,
  });
  return directory;
}

test("the unchanged historical four cases bind the complete source-defined facade", () => {
  const loaded = loadTypecheckerManifest(path.join(root, "manifest.json"));
  const rows = loaded.cases.filter((row) => row.pack === libraryProviderPack);
  assert.deepEqual(
    rows.map((row) => row.case),
    caseIds,
  );
  assert.deepEqual(
    rows.map((row) => row.diagnostics.length),
    [0, 1, 3, 4],
  );
  const expected = bindLibraryProvider(root, fixture()).providerContext;
  assert(expected);
  assert.equal(expected.files.length, 8);
  assert.equal(
    expected.files.reduce((sum, file) => sum + file.bytes, 0),
    8011,
  );
  for (const row of rows) {
    assert.deepEqual(row.providerContext, expected);
    validateLibraryProviderObservation(row, syntheticLibraryProvider(row));
  }
  assert(
    loaded.cases
      .filter((row) => row.pack !== libraryProviderPack)
      .every((row) => !Object.hasOwn(row, "providerContext")),
  );
});

test("historical provider admission refuses altered source, context, pack and manifest bytes", async (t) => {
  const mutations: [string, (directory: string) => void][] = [
    [
      "provider byte",
      (dir) =>
        fs.appendFileSync(
          path.join(dir, libraryProviderPack, "historical-provider/vue/index.d.ts.txt"),
          " ",
        ),
    ],
    [
      "provider missing",
      (dir) =>
        fs.unlinkSync(
          path.join(
            dir,
            libraryProviderPack,
            "historical-provider/@vue/runtime-dom/index.d.ts.txt",
          ),
        ),
    ],
    [
      "provider symlink",
      (dir) => {
        const file = path.join(dir, libraryProviderPack, "historical-provider/vue/index.d.ts.txt");
        fs.unlinkSync(file);
        fs.symlinkSync(
          path.join(root, libraryProviderPack, "historical-provider/vue/index.d.ts.txt"),
          file,
        );
      },
    ],
    [
      "context paths",
      (dir) =>
        fs.appendFileSync(
          path.join(dir, libraryProviderPack, "historical-provider/context.json"),
          " ",
        ),
    ],
    [
      "old pack",
      (dir) => fs.appendFileSync(path.join(dir, libraryProviderPack, "cases.json"), " "),
    ],
    [
      "old input",
      (dir) =>
        fs.appendFileSync(path.join(dir, libraryProviderPack, "reported/src/App.vue.txt"), " "),
    ],
    [
      "old manifest records",
      (dir) => fs.writeFileSync(path.join(dir, "manifest.json"), '{"cases":[]}'),
    ],
  ];
  for (const [name, change] of mutations)
    await t.test(name, () => {
      const directory = sandbox();
      try {
        change(directory);
        assert.throws(() => bindLibraryProvider(directory, fixture()));
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    });
});

test("facade selection is closed to the old exact test, case and pack hash", () => {
  assert.throws(() => bindLibraryProvider(root, { ...fixture(), test: "wrong" }));
  assert.throws(() => bindLibraryProvider(root, fixture("new-case")));
  assert.throws(() =>
    bindLibraryProvider(root, {
      ...fixture(),
      packReference: { path: `${libraryProviderPack}/cases.json`, sha256: "0".repeat(64) },
    }),
  );
});

test("native provider observations require every actual byte witness and reject context leakage", () => {
  const planned = bindLibraryProvider(root, fixture());
  assert(planned.providerContext);
  assert.throws(() => validateLibraryProviderObservation(planned, {}));
  for (const mutate of [
    (proof: NonNullable<typeof planned.providerContext>) => {
      proof.files.pop();
    },
    (proof: NonNullable<typeof planned.providerContext>) => {
      proof.files[0].sha256 = "0".repeat(64);
    },
    (proof: NonNullable<typeof planned.providerContext>) => {
      proof.files[0].bytes++;
    },
    (proof: NonNullable<typeof planned.providerContext>) => {
      proof.files[0].file = "node_modules/other";
    },
    (proof: NonNullable<typeof planned.providerContext>) => {
      proof.reference.sha256 = "0".repeat(64);
    },
  ]) {
    const proof = syntheticLibraryProvider(planned).providerContext;
    assert(proof);
    mutate(proof);
    assert.throws(() => validateLibraryProviderObservation(planned, { providerContext: proof }));
  }
  assert.throws(() =>
    validateLibraryProviderObservation(
      { pack: "library-generic-props-real-vue-13021" },
      { providerContext: planned.providerContext },
    ),
  );
});

test("effective native mirror proof refuses missing paths, altered bytes and relative roots", () => {
  const planned = bindLibraryProvider(root, fixture());
  validateLibraryProviderObservation(planned, syntheticLibraryProvider(planned));
  assert.throws(() =>
    validateLibraryProviderObservation(planned, { providerContext: planned.providerContext }),
  );
  for (const change of [
    (proof: Record<string, unknown>) => {
      delete proof.mirrorFiles;
    },
    (proof: Record<string, unknown>) => {
      delete proof.mirrorRoot;
    },
    (proof: Record<string, unknown>) => {
      proof.mirrorRoot = "relative/mirror";
    },
    (proof: Record<string, unknown>) => {
      proof.mirrorFiles = [];
    },
  ]) {
    const proof: Record<string, unknown> = structuredClone(
      syntheticLibraryProvider(planned).providerContext!,
    );
    change(proof);
    assert.throws(() => validateLibraryProviderObservation(planned, { providerContext: proof }));
  }
  for (const field of ["sha256", "file", "bytes"] as const) {
    const proof = syntheticLibraryProvider(planned).providerContext!;
    if (field === "bytes") proof.mirrorFiles[0].bytes++;
    else proof.mirrorFiles[0][field] = field === "sha256" ? "0".repeat(64) : "node_modules/other";
    assert.throws(() => validateLibraryProviderObservation(planned, { providerContext: proof }));
  }
});

test("the additive real-Vue successor preserves old inputs and independently retained reference packets", () => {
  const name = "library-generic-props-real-vue-13021";
  const loaded = loadTypecheckerManifest(path.join(root, "manifest.json"));
  const old = loaded.cases.filter((row) => row.pack === libraryProviderPack);
  const next = loaded.cases.filter((row) => row.pack === name);
  assert.deepEqual(
    next.map((row) => row.case),
    caseIds,
  );
  assert.deepEqual(
    next.map((row) => row.diagnostics.length),
    [0, 1, 3, 6],
  );
  assert(next.every((row) => !Object.hasOwn(row, "providerContext")));
  assert(next.every((row) => row.sourceRevision === "cfb407193809dade9ff86b940d40c2e9520af91a"));
  assert.equal(
    sha256(fs.readFileSync(path.join(root, name, "cases.json"))),
    "3ef1cd8ca067c95cb175d58c44b6b20e38460aaef50d53dc8fa2b52ef35674d6",
  );
  for (const [index, row] of next.entries()) {
    if (index < 3) assert.deepEqual(row.diagnostics, old[index].diagnostics);
    assert.deepEqual(
      row.inputs.map((input) => [input.file, input.sha256]),
      old[index].inputs.map((input) => [input.file, input.sha256]),
    );
    for (const input of row.inputs)
      assert.deepEqual(
        fs.readFileSync(path.join(root, input.path)),
        fs.readFileSync(path.join(root, input.path.replace(name, libraryProviderPack))),
      );
  }
  assert.deepEqual(
    next[3].diagnostics.map((row) => [row.line, row.column]),
    [
      [6, 32],
      [7, 34],
      [8, 27],
      [10, 32],
      [11, 34],
      [12, 27],
    ],
  );
  type Reference = {
    files: { path: string; bytes: number; sha256: string }[];
    referenceCounts: number[];
    canonContractCounts: number[];
  };
  const referenceRoot = path.join(root, name, "reference");
  const authority = JSON.parse(
    fs.readFileSync(path.join(referenceRoot, "authority.json"), "utf8"),
  ) as Reference;
  assert.deepEqual(authority.referenceCounts, [0, 1, 2, 6]);
  assert.deepEqual(authority.canonContractCounts, [0, 1, 3, 6]);
  assert.equal(authority.files.length, 11);
  for (const artifact of authority.files) {
    const bytes = fs.readFileSync(path.join(referenceRoot, artifact.path));
    assert.equal(bytes.length, artifact.bytes);
    assert.equal(sha256(bytes), artifact.sha256);
  }
  assert.equal(
    sha256(fs.readFileSync(path.join(referenceRoot, "full-reference-packets.json"))),
    "3db573e9231f0a3c577c509a7be8058bc67c5cb9376c9c052c3521c41ed02349",
  );
});

test("source facade images match the owning constants and the eleven original files stay frozen", () => {
  type Context = { files: { constant: string; source: string; sha256: string; bytes: number }[] };
  type Freeze = {
    immutablePackFiles: { path: string; sha256: string }[];
    originalGlobalFiles: { path: string; gitBlob: string; sha256: string }[];
    registryMapping: Record<string, string>;
  };
  const context = JSON.parse(
    fs.readFileSync(
      path.join(root, libraryProviderPack, "historical-provider/context.json"),
      "utf8",
    ),
  ) as Context;
  const source = fs.readFileSync(
    fileURLToPath(
      new URL("../../crates/vize_canon/src/batch/runtime_deps/stubs.rs", import.meta.url),
    ),
    "utf8",
  );
  for (const image of context.files) {
    const matches = [
      ...source.matchAll(new RegExp(`const ${image.constant}: &str = r#"([\\s\\S]*?)"#;`, "g")),
    ];
    assert.equal(matches.length, 1);
    const bytes = Buffer.from(matches[0][1]);
    assert.equal(bytes.length, image.bytes);
    assert.equal(sha256(bytes), image.sha256);
    assert.deepEqual(fs.readFileSync(path.join(root, libraryProviderPack, image.source)), bytes);
  }
  const freeze = JSON.parse(
    fs.readFileSync(
      path.join(root, libraryProviderPack, "historical-provider/original-corpus.json"),
      "utf8",
    ),
  ) as Freeze;
  assert.equal(freeze.immutablePackFiles.length, 11);
  for (const file of freeze.immutablePackFiles)
    assert.equal(sha256(fs.readFileSync(path.join(root, "../../../..", file.path))), file.sha256);
  assert.deepEqual(
    freeze.originalGlobalFiles.map((file) => [file.gitBlob, file.sha256]),
    [
      [
        "ac4e02b0a561d94101b468771d095f49c4c58233",
        "ab51f4d869daaa61bd1ad78e1b4d588264eb033b03bbfbd6152bfe93648a8a2b",
      ],
      [
        "c6c81e7803378f7de95a39f1dfaa6430a0a0e7a1",
        "974dfa77d145ac0ba4ce539b0edff7569c4616ee2576f09839ec65235d8651d5",
      ],
    ],
  );
  assert.deepEqual(freeze.registryMapping, { [libraryProviderPack]: libraryProviderTest });
});
