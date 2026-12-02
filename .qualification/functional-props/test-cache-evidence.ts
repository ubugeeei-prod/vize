/** Corrupt-data retention controls only; no product/native/build invocation. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fatalUtf8, object, packet, readJson, sha } from "./protocol.ts";
import { nativeBuildInfo, retainNativeCache, validateNativeCache } from "./cache-evidence.ts";
import { observeNoSdkDependencies, observeSdkDependencies } from "./sdk-dependencies.ts";
import { retainInvocationResult } from "./invocation.ts";
import { context, inspections } from "./test-support-sdk.ts";
const native = (): Record<string, unknown> => ({
  version: "7.0.2",
  options: { strict: true },
  fileNames: ["src/first.ts", "src/second.ts"],
  fileInfos: [
    "synthetic-first-version",
    { version: "synthetic-second-version", affectsGlobalScope: true },
  ],
  semanticDiagnosticsPerFile: [
    1,
    [2, [{ category: 1, code: 2322, messageText: "synthetic-only" }]],
  ],
});
function cache(files: Record<string, string | Buffer>): {
  root: string;
  evidence: string;
  cleanup: () => void;
} {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "functional-cache-proof-")),
    root = path.join(directory, "cache");
  fs.mkdirSync(root);
  for (const [relative, bytes] of Object.entries(files)) {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  }
  return {
    root,
    evidence: path.join(directory, "evidence"),
    cleanup: () => fs.rmSync(directory, { recursive: true, force: true }),
  };
}
test("native cache validator preserves raw content and full pinned envelope with exact receipt pairing", () => {
  const bytes = JSON.stringify(native()),
    receipt = '{"key":"synthetic-unit-key","augmentations":{}}';
  const ctx = cache({
    "canon/project/program.tsbuildinfo": bytes,
    "canon/project/program.receipt.tsbuildinfo": receipt,
  });
  try {
    const retained = retainNativeCache(ctx.root, ctx.evidence);
    // The proof survives disposal of the owning cache, as hosted cleanup does.
    fs.rmSync(ctx.root, { recursive: true });
    const result = validateNativeCache(retained);
    assert.deepEqual(result.programs[0]!.program.raw, native());
    assert.equal(result.receipts[0]!.key, "synthetic-unit-key");
    assert.equal(result.receipts[0]!.buildInfo, "canon/project/program.tsbuildinfo");
    assert.equal(result.witness.buildInfo[0]!.sha256, sha(bytes));
    for (const file of retained.files) assert.deepEqual(fs.readFileSync(file.retained), file.data);
    assert.equal(
      object(readJson(path.join(ctx.evidence, "retained-cache.json"))).validationStarted,
      false,
    );
  } finally {
    ctx.cleanup();
  }
});
test("corrupt first native JSON retains every later native and receipt before refusal", () => {
  const files = {
      "a-first.tsbuildinfo": Buffer.from('{"version":'),
      "a-first.receipt.tsbuildinfo": Buffer.from('{"key":"first-key"}'),
      "z-last.tsbuildinfo": Buffer.from(JSON.stringify(native())),
      "z-last.receipt.tsbuildinfo": Buffer.from('{"key":"last-key"}'),
    },
    ctx = cache(files);
  try {
    const retained = retainNativeCache(ctx.root, ctx.evidence);
    assert.throws(() => validateNativeCache(retained));
    assert.equal(retained.files.length, 4);
    for (const [name, bytes] of Object.entries(files))
      assert.deepEqual(fs.readFileSync(path.join(ctx.evidence, "raw-build-info", name)), bytes);
  } finally {
    ctx.cleanup();
  }
});
test("malformed native cache preserves command, status, signal and spawn error before refusal", () => {
  const files = {
    "a-first.tsbuildinfo": Buffer.from('{"version":'),
    "a-first.receipt.tsbuildinfo": Buffer.from('{"key":"first-key"}'),
    "z-last.tsbuildinfo": Buffer.from(JSON.stringify(native())),
    "z-last.receipt.tsbuildinfo": Buffer.from('{"key":"last-key"}'),
  };
  const ctx = cache(files);
  try {
    for (const [index, outcome] of [
      { status: 7, signal: null },
      { status: null, signal: "SIGTERM" as const, error: new Error("unit timeout") },
    ].entries()) {
      const raw = path.join(ctx.evidence, String(index));
      fs.mkdirSync(raw, { recursive: true });
      const command = ["/unit/fake-vize", "check", "."],
        supervisor = ["/unit/timeout", ...command],
        stdout = Buffer.from([0xc3, 0x28]),
        stderr = Buffer.from("unit raw stderr");
      const retained = retainInvocationResult(
        raw,
        ctx.root,
        { command, supervisor },
        {
          ...outcome,
          stdout,
          stderr,
        },
      );
      assert.throws(() => validateNativeCache(retained.cache));
      const saved = object(readJson(path.join(raw, "invocation-process.json")));
      assert.deepEqual(saved, {
        command,
        supervisor,
        exitCode: outcome.status,
        signal: outcome.signal,
        spawnError: "error" in outcome ? outcome.error.message : null,
        stdoutSha256: sha(stdout),
        stderrSha256: sha(stderr),
      });
      assert.deepEqual(fs.readFileSync(path.join(raw, "stdout.json")), stdout);
      assert.deepEqual(fs.readFileSync(path.join(raw, "stderr.txt")), stderr);
      for (const [name, bytes] of Object.entries(files))
        assert.deepEqual(
          fs.readFileSync(path.join(raw, "cache-after/raw-build-info", name)),
          bytes,
        );
    }
  } finally {
    ctx.cleanup();
  }
});
test("fatal UTF8 refuses malformed bytes in native, receipt and CLI stdout after exact retention", () => {
  const invalid = Buffer.from([0x22, 0xc3, 0x28, 0x22]);
  assert.throws(() => fatalUtf8(invalid), TypeError);
  const inject = (text: string): Buffer => {
    const parts = text.split("MALFORMED_BYTE_MARKER");
    assert.equal(parts.length, 2);
    return Buffer.concat([
      Buffer.from(parts[0]!),
      Buffer.from([0xc3, 0x28]),
      Buffer.from(parts[1]!),
    ]);
  };
  for (const member of ["program.tsbuildinfo", "program.receipt.tsbuildinfo"]) {
    const malformed = inject(
      member.endsWith(".receipt.tsbuildinfo")
        ? '{"key":"MALFORMED_BYTE_MARKER"}'
        : JSON.stringify({ ...native(), fileInfos: ["MALFORMED_BYTE_MARKER", "second-version"] }),
    );
    // A lossy decoder would turn this corruption into accepted JSON strings.
    assert.doesNotThrow(() => JSON.parse(malformed.toString("utf8")) as unknown);
    const ctx = cache({
      "program.tsbuildinfo": JSON.stringify(native()),
      "program.receipt.tsbuildinfo": '{"key":"unit-key"}',
      [member]: malformed,
    });
    try {
      const retained = retainNativeCache(ctx.root, ctx.evidence);
      assert.throws(() => validateNativeCache(retained), TypeError);
      assert.deepEqual(
        fs.readFileSync(path.join(ctx.evidence, "raw-build-info", member)),
        malformed,
      );
      assert.equal(retained.files.length, 2);
    } finally {
      ctx.cleanup();
    }
  }
  const ctx = cache({});
  try {
    const stdout = path.join(ctx.root, "stdout.json");
    const malformed = inject(
      JSON.stringify({
        files: [{ file: "src/App.vue", diagnostics: ["error:1:1 [TS2322] MALFORMED_BYTE_MARKER"] }],
        programs: [
          { root: ".", tsconfig: "tsconfig.json", compilerOptions: {}, files: ["src/App.vue"] },
        ],
        errorCount: 1,
        warningCount: 0,
        fileCount: 1,
      }),
    );
    fs.writeFileSync(stdout, malformed);
    assert.equal(packet(malformed.toString("utf8"), ["src/App.vue"]).errorCount, 1);
    assert.throws(() => packet(fatalUtf8(fs.readFileSync(stdout)), ["src/App.vue"]), TypeError);
    assert.deepEqual(fs.readFileSync(stdout), malformed);
  } finally {
    ctx.cleanup();
  }
  assert.equal(fatalUtf8(Buffer.from('"日本語"')), '"日本語"');
  assert.throws(() => packet(fatalUtf8(Buffer.from([0xef, 0xbb, 0xbf, ...Buffer.from("{}")])), []));
});
test("receipt keys and same-directory matching buildinfo remain mandatory", () => {
  for (const files of [
    { "program.tsbuildinfo": JSON.stringify(native()) },
    { "program.receipt.tsbuildinfo": '{"key":"unit-key"}' },
    {
      "program.tsbuildinfo": JSON.stringify(native()),
      "other.receipt.tsbuildinfo": '{"key":"unit-key"}',
    },
    {
      "canon/program.tsbuildinfo": JSON.stringify(native()),
      "xdg/program.receipt.tsbuildinfo": '{"key":"unit-key"}',
    },
    ...["", "   ", null, 42].map((key) => ({
      "program.tsbuildinfo": JSON.stringify(native()),
      "program.receipt.tsbuildinfo": JSON.stringify({ key }),
    })),
  ]) {
    const ctx = cache(files);
    try {
      assert.throws(() => validateNativeCache(retainNativeCache(ctx.root, ctx.evidence)));
    } finally {
      ctx.cleanup();
    }
  }
  const ctx = cache({});
  try {
    const retained = retainNativeCache(ctx.root, ctx.evidence);
    assert.deepEqual(validateNativeCache(retained, true).witness, { receipts: [], buildInfo: [] });
    assert.throws(() => validateNativeCache(retained));
  } finally {
    ctx.cleanup();
  }
});
test("Corsa version, file names/info versions, nonempty semantic list and finite options reject malformed envelopes", () => {
  const mutations: ((value: Record<string, unknown>) => void)[] = [
    (value) => {
      value.version = "7.0.1";
    },
    (value) => {
      value.fileNames = [];
    },
    (value) => {
      value.fileNames = [""];
      value.fileInfos = ["v"];
    },
    (value) => {
      value.fileNames = [1, "src/second.ts"];
    },
    (value) => {
      value.fileInfos = [];
    },
    (value) => {
      value.fileInfos = ["", "v"];
    },
    (value) => {
      value.fileInfos = [{}, "v"];
    },
    (value) => {
      value.fileInfos = [{ version: 4 }, "v"];
    },
    (value) => {
      delete value.options;
    },
    (value) => {
      value.options = [];
    },
    (value) => {
      value.semanticDiagnosticsPerFile = [];
    },
    (value) => {
      value.semanticDiagnosticsPerFile = {};
    },
  ];
  for (const mutate of mutations) {
    const value = native();
    mutate(value);
    assert.throws(() => nativeBuildInfo(Buffer.from(JSON.stringify(value))));
  }
  for (const text of [
    '{"version":"7.0.2","version":"7.0.2"}',
    '{"options":{"value":1e999}}',
    '{"program":{}}',
  ])
    assert.throws(() => nativeBuildInfo(Buffer.from(text)));
});
test("SDK-positive and original-workload absence observers retain all raw members before corrupt-first refusal", () => {
  for (const sdk of [false, true]) {
    const ctx = context(inspections.layout),
      evidence = path.join(ctx.root, "corrupt-evidence");
    const files = {
      "a-first.tsbuildinfo": "{",
      "z-last.tsbuildinfo": JSON.stringify(native()),
      "z-last.receipt.tsbuildinfo": '{"key":"unit-key"}',
    };
    try {
      for (const [file, bytes] of Object.entries(files))
        fs.writeFileSync(path.join(ctx.cache, file), bytes);
      assert.throws(() =>
        sdk
          ? observeSdkDependencies(ctx.cache, ctx.project, inspections.layout, evidence)
          : observeNoSdkDependencies(ctx.cache, [], evidence),
      );
      for (const [file, bytes] of Object.entries(files))
        assert.deepEqual(
          fs.readFileSync(path.join(evidence, "raw-build-info", file)),
          Buffer.from(bytes),
        );
    } finally {
      ctx.cleanup();
    }
  }
});
