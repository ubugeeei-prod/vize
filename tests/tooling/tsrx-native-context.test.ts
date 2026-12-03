/** Finite raw-fixture/synthetic-context controls; no fresh native or latency evidence. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { nativeContextFixture } from "./tsrx-native-context-fixture.ts";
import {
  nativeBuildInfo,
  validateNativeCache,
} from "../../tools/benchmarks/scripts/tsrx-observation/native-checked-cache.ts";
import {
  object,
  parseJson,
} from "../../tools/benchmarks/scripts/tsrx-observation/native-context-protocol.ts";
import {
  validateMinimalContext,
  retainAuthoredInputs,
  assertAuthoredUnchanged,
} from "../../tools/benchmarks/scripts/tsrx-observation/control-source-context.ts";
import type { RawCacheSnapshot } from "../../tools/benchmarks/scripts/tsrx-observation/raw-cache-snapshot.ts";

type Fixture = ReturnType<typeof nativeContextFixture>;
function retained(f: Fixture, snapshot: RawCacheSnapshot) {
  const rows = snapshot.files.map((row) => ({ ...row, path: join(row.root, row.path) }));
  return {
    root: f.lease.cache.root,
    evidence: join(f.directory, "validation"),
    files: rows.filter((row) => row.path.endsWith(".tsbuildinfo")),
    inputs: rows,
  };
}
function changeNative(f: Fixture, change: (raw: Record<string, unknown>) => void) {
  const raw = object(parseJson(fs.readFileSync(f.nativeFile, "utf8")));
  change(raw);
  fs.writeFileSync(f.nativeFile, JSON.stringify(raw));
}
test("byte-exact actual clean7.0.2 fixture keeps109 infos and opaque versions with complete replay context", () => {
  const f = nativeContextFixture();
  try {
    const raw = fs.readFileSync(f.nativeFile),
      program = nativeBuildInfo(raw);
    assert.equal(program.fileNames.length, 109);
    assert.equal(program.fileInfos.length, 109);
    assert.deepEqual(program.semanticState, {
      kind: "unchanged-clean",
      representation: "absent",
      diagnosticFiles: [],
      changeFileSet: undefined,
      errors: undefined,
      semanticErrors: undefined,
      checkPending: undefined,
      noCheck: undefined,
    });
    const result = validateNativeCache(retained(f, f.snapshot()), false, f.context);
    assert.equal(result.programs.length, 1);
    assert.equal(result.receipts.length, 1);
    assert.deepEqual(fs.readFileSync(f.nativeFile), raw);
  } finally {
    f.cleanup();
  }
});
test("synthetic minimal legacy option envelope requires full public/config/root/receipt context", () => {
  const f = nativeContextFixture(true);
  try {
    const inventory = retainAuthoredInputs(f.project, join(f.directory, "before"));
    const result = validateMinimalContext(
      f.snapshot(),
      JSON.stringify(f.context.packet),
      f.project,
      inventory,
      join(f.directory, "minimal-context"),
    );
    assert.deepEqual(result, f.context.packet);
    assert.equal(result.fileCount, 2);
  } finally {
    f.cleanup();
  }
});
test("byte-exact actual error7.0.2 fixture keeps121 infos and14 recorded diagnostic rows", () => {
  const f = nativeContextFixture();
  try {
    const program = nativeBuildInfo(
      fs.readFileSync(
        new URL(
          "./fixtures/tsrx-observer/native-cache-7.0.2/error/tsconfig.tsbuildinfo.raw",
          import.meta.url,
        ),
      ),
    );
    assert.equal(program.fileNames.length, 121);
    assert.equal(program.fileInfos.length, 121);
    assert.equal(program.semanticState.kind, "recorded-diagnostics");
    assert.equal(program.semanticState.diagnosticFiles.length, 14);
  } finally {
    f.cleanup();
  }
});
test("omitted semantic rows without complete context refuse after all raw source bytes survive", () => {
  const f = nativeContextFixture();
  try {
    const snapshot = f.snapshot();
    assert.throws(() => validateNativeCache(retained(f, snapshot)), /complete checked packet/);
    assert.equal(snapshot.files.filter((row) => row.path.endsWith(".tsbuildinfo")).length, 2);
    assert(snapshot.files.some((row) => row.path.endsWith("src/App.vue.ts")));
    assert(fs.existsSync(f.nativeFile));
  } finally {
    f.cleanup();
  }
});
const nativeMutants: [string, (raw: Record<string, unknown>) => void, RegExp][] = [
  [
    "noCheck",
    (raw) => {
      object(raw.options).noCheck = true;
    },
    /disabled native checking/,
  ],
  [
    "checkPending",
    (raw) => {
      raw.checkPending = true;
    },
    /pending native checking/,
  ],
  [
    "changed source set",
    (raw) => {
      raw.changeFileSet = [1];
    },
    /changed native files/,
  ],
  [
    "numeric UNCACHED semantic row",
    (raw) => {
      raw.semanticDiagnosticsPerFile = [1];
    },
    /UNCACHED/,
  ],
  [
    "clean errors flag",
    (raw) => {
      raw.errors = true;
    },
    /contradicts errors/,
  ],
  [
    "clean semanticErrors flag",
    (raw) => {
      raw.semanticErrors = true;
    },
    /contradicts semanticErrors/,
  ],
  [
    "malformed pending flag",
    (raw) => {
      raw.checkPending = "false";
    },
    /invalid native checkPending/,
  ],
  [
    "duplicate semantic IDs",
    (raw) => {
      raw.semanticDiagnosticsPerFile = [
        [1, [{ code: 1, messageKey: "x" }]],
        [1, [{ code: 1, messageKey: "x" }]],
      ];
    },
    /duplicate native semantic file ID/,
  ],
  [
    "missing native fileInfo",
    (raw) => {
      assert(Array.isArray(raw.fileInfos));
      raw.fileInfos.pop();
    },
    /fileNames\/fileInfos length mismatch/,
  ],
  [
    "empty opaque native version",
    (raw) => {
      assert(Array.isArray(raw.fileInfos));
      raw.fileInfos[0] = "";
    },
    /native content version/,
  ],
  [
    "duplicate native root",
    (raw) => {
      assert(Array.isArray(raw.root));
      raw.root.push(raw.root[0]);
    },
    /duplicate native root ID/,
  ],
  [
    "unreviewed native compiler option",
    (raw) => {
      object(raw.options).isolatedModules = true;
    },
    /unreviewed native compiler options/,
  ],
];
for (const [name, mutate, reason] of nativeMutants)
  test(`native context refuses ${name} with raw members retained`, () => {
    const f = nativeContextFixture();
    try {
      changeNative(f, mutate);
      const snapshot = f.snapshot();
      assert.throws(() => validateNativeCache(retained(f, snapshot), false, f.context), reason);
      for (const row of snapshot.files) assert.deepEqual(fs.readFileSync(row.retained), row.data);
      assert(fs.existsSync(f.nativeFile));
    } finally {
      f.cleanup();
    }
  });
test("malformed native UTF8 refuses only after all original bytes are retained", () => {
  const f = nativeContextFixture();
  try {
    const invalid = Buffer.from([0xff, 0, 0xfe]);
    fs.writeFileSync(f.nativeFile, invalid);
    const snapshot = f.snapshot();
    assert.throws(() => validateNativeCache(retained(f, snapshot), false, f.context), TypeError);
    const row = snapshot.files.find((entry) => entry.original === f.nativeFile)!;
    assert.deepEqual(fs.readFileSync(row.retained), invalid);
    assert(snapshot.files.some((entry) => entry.path.endsWith("src/App.vue.ts")));
  } finally {
    f.cleanup();
  }
});
test("duplicate native JSON keys refuse after raw custody rather than disappearing", () => {
  const f = nativeContextFixture();
  try {
    fs.writeFileSync(f.nativeFile, '{"version":"7.0.2","version":"7.0.2"}');
    const snapshot = f.snapshot();
    assert.throws(
      () => validateNativeCache(retained(f, snapshot), false, f.context),
      /duplicate JSON key/,
    );
  } finally {
    f.cleanup();
  }
});
test("complete checked context refuses a missing paired native receipt", () => {
  const f = nativeContextFixture();
  try {
    fs.unlinkSync(f.receiptFile);
    assert.throws(
      () => validateNativeCache(retained(f, f.snapshot()), false, f.context),
      /receipt required/,
    );
  } finally {
    f.cleanup();
  }
});
test("complete checked context refuses an unpaired foreign receipt", () => {
  const f = nativeContextFixture();
  try {
    fs.renameSync(f.receiptFile, join(f.generated, ".vize-buildinfo/foreign.receipt.tsbuildinfo"));
    assert.throws(
      () => validateNativeCache(retained(f, f.snapshot()), false, f.context),
      /matching actual build-info/,
    );
  } finally {
    f.cleanup();
  }
});
test("complete checked context refuses absent retained generated source", () => {
  const f = nativeContextFixture();
  try {
    const snapshot = f.snapshot(),
      missing = snapshot.files.find((row) => row.path.endsWith("src/App.vue.ts"))!;
    snapshot.files = snapshot.files.filter((row) => row !== missing);
    assert.throws(
      () => validateNativeCache(retained(f, snapshot), false, f.context),
      /retained generated/,
    );
  } finally {
    f.cleanup();
  }
});
test("complete checked context refuses changed authored bytes", () => {
  const f = nativeContextFixture();
  try {
    fs.appendFileSync(join(f.project, "src/App.vue"), "changed");
    assert.throws(() => validateNativeCache(retained(f, f.snapshot()), false, f.context));
  } finally {
    f.cleanup();
  }
});
test("complete checked context refuses a changed whole public program", () => {
  const f = nativeContextFixture();
  try {
    f.context.packet.programs[0]!.compilerOptions.strict = false;
    assert.throws(() => validateNativeCache(retained(f, f.snapshot()), false, f.context));
  } finally {
    f.cleanup();
  }
});
test("a clean native record cannot establish a public error packet", () => {
  const f = nativeContextFixture();
  try {
    f.context.packet.files[0]!.diagnostics = ["error:1:1 [TS1] synthetic contradiction"];
    f.context.packet.errorCount = 1;
    assert.throws(
      () => validateNativeCache(retained(f, f.snapshot()), false, f.context),
      /public error packet/,
    );
  } finally {
    f.cleanup();
  }
});
test("minimal context refuses an authored config that redefines its expected envelope", () => {
  const f = nativeContextFixture(true);
  try {
    const config = object(parseJson(fs.readFileSync(join(f.project, "tsconfig.json"), "utf8")));
    object(config.compilerOptions).strict = false;
    fs.writeFileSync(join(f.project, "tsconfig.json"), JSON.stringify(config));
    const before = retainAuthoredInputs(f.project, join(f.directory, "before"));
    assert.throws(
      () =>
        validateMinimalContext(
          f.snapshot(),
          JSON.stringify(f.context.packet),
          f.project,
          before,
          join(f.directory, "minimal-context"),
        ),
      /frozen legacy/,
    );
  } finally {
    f.cleanup();
  }
});
test("source mutation control retains actual changed config before refusing equality", () => {
  const f = nativeContextFixture(true);
  try {
    const before = retainAuthoredInputs(f.project, join(f.directory, "before"));
    fs.appendFileSync(join(f.project, "tsconfig.json"), "\n ");
    const after = retainAuthoredInputs(f.project, join(f.directory, "after"));
    assert.throws(() => assertAuthoredUnchanged(before, after), /actual authored/);
    assert.deepEqual(
      fs.readFileSync(join(f.directory, "after/files/tsconfig.json")),
      fs.readFileSync(join(f.project, "tsconfig.json")),
    );
  } finally {
    f.cleanup();
  }
});
