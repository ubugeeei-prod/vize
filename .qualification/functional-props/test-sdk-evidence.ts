/** Synthetic evidence controls and independent reference checks; no product invocation. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ROOT, array, object, readJson } from "./protocol.ts";
import {
  REQUIRED_SDK_FILES,
  inspectSdkProgram,
  observeNoSdkDependencies,
  observeSdkDependencies,
} from "./sdk-dependencies.ts";
import { assertIsolatedEvidenceRoot, inspectSdkIsolation } from "./sdk-isolation.ts";
import { verifySdkDiagnosticLaw } from "./sdk-oracle.ts";
import { context, inspections, plan } from "./test-support-sdk.ts";
import type { Packet } from "./protocol.ts";

function synthetic(ctx: ReturnType<typeof context>): Record<string, unknown> {
  return {
    // Synthetic envelope only: matching pinned fields grants no host credit.
    version: "7.0.2",
    options: { strict: true },
    semanticDiagnosticsPerFile: [[1, [{ code: 2322, messageKey: "synthetic-only" }]]],
    fileNames: [
      path.join(ctx.project, "src/sdk-consumer.ts"),
      ...REQUIRED_SDK_FILES.map((file) => path.join(ctx.provider, file)),
    ],
    fileInfos: [
      "consumer-unit-version",
      { version: "entry-unit-version" },
      "raw-unit-version",
      { version: "generated-unit-version" },
    ],
  };
}
test("actual-file-list parser binds SDK paths, Git identities and content versions in one consumer program", () => {
  const ctx = context(inspections.layout);
  try {
    const value = synthetic(ctx),
      file = path.join(ctx.cache, "program.tsbuildinfo"),
      bytes = Buffer.from(JSON.stringify(value));
    fs.writeFileSync(file, bytes);
    fs.writeFileSync(
      path.join(ctx.cache, "program.receipt.tsbuildinfo"),
      '{"key":"unit-only-key"}',
    );
    const result = object(inspectSdkProgram(bytes, file, ctx.project, inspections.layout));
    const loaded = array(result.loadedSdkDeclarations).map(object);
    assert.equal(loaded.length, 3);
    assert.deepEqual(
      loaded.map((row) => row.contentVersion),
      ["entry-unit-version", "raw-unit-version", "generated-unit-version"],
    );
    for (const row of loaded) assert.ok(row.gitBlobSha1 && row.sha256);
    const evidence = object(
      observeSdkDependencies(
        ctx.cache,
        ctx.project,
        inspections.layout,
        path.join(ctx.root, "evidence"),
      ),
    );
    assert.equal(object(evidence.program).buildInfoSha256, result.buildInfoSha256);
    assert.equal(array(evidence.rawFiles).length, 2);
    assert.deepEqual(
      fs.readFileSync(path.join(ctx.root, "evidence/raw-build-info/program.tsbuildinfo")),
      bytes,
    );
  } finally {
    ctx.cleanup();
  }
});
test("inline, partial, duplicated, wrong-role or missing-version dependencies are refused", () => {
  const ctx = context(inspections.layout),
    foreign = context(inspections.baseline);
  try {
    const file = path.join(ctx.cache, "program.tsbuildinfo");
    const check = (value: unknown) =>
      inspectSdkProgram(Buffer.from(JSON.stringify(value)), file, ctx.project, inspections.layout);
    for (const mutate of [
      (value: Record<string, unknown>) => {
        array(value.fileNames).pop();
        array(value.fileInfos).pop();
      },
      (value: Record<string, unknown>) => {
        value.fileNames = [
          path.join(ctx.project, "src/sdk-consumer.ts"),
          path.join(ctx.root, "__vize_helpers.d.ts"),
        ];
        value.fileInfos = ["source", "inline"];
      },
      (value: Record<string, unknown>) => {
        const names = array(value.fileNames),
          infos = array(value.fileInfos);
        names.push(names[1]);
        infos.push(infos[1]);
      },
      (value: Record<string, unknown>) => {
        array(value.fileNames)[1] = path.join(foreign.provider, "virtual-ts.d.mts");
      },
      (value: Record<string, unknown>) => {
        array(value.fileInfos)[2] = {};
      },
    ]) {
      const value = synthetic(ctx);
      mutate(value);
      assert.throws(() => check(value));
    }
    fs.writeFileSync(file, JSON.stringify({ program: synthetic(ctx) }));
    assert.throws(() =>
      observeSdkDependencies(
        ctx.cache,
        ctx.project,
        inspections.layout,
        path.join(ctx.root, "unknown-schema"),
      ),
    );
  } finally {
    ctx.cleanup();
    foreign.cleanup();
  }
});
test("no-SDK original-workload evidence rejects public SDK module loading", () => {
  const ctx = context(inspections.layout);
  try {
    const file = path.join(ctx.cache, "program.tsbuildinfo"),
      sdkNames = inspections.layout.declarations.map((row) => path.basename(row.path));
    fs.writeFileSync(
      file,
      JSON.stringify({
        version: "7.0.2",
        options: { strict: true },
        semanticDiagnosticsPerFile: [[1, [{ code: 2322, messageKey: "synthetic-only" }]]],
        fileNames: [
          path.join(ctx.project, "src/App.vue"),
          path.join(ctx.cache, "__vize_helpers.d.ts"),
        ],
        fileInfos: ["app-unit-version", "helpers-unit-version"],
      }),
    );
    fs.writeFileSync(
      path.join(ctx.cache, "program.receipt.tsbuildinfo"),
      '{"key":"unit-only-key"}',
    );
    observeNoSdkDependencies(ctx.cache, sdkNames, path.join(ctx.root, "absent"));
    fs.writeFileSync(
      file,
      JSON.stringify({
        version: "7.0.2",
        options: {},
        semanticDiagnosticsPerFile: [[1, [{ code: 2322, messageKey: "synthetic-only" }]]],
        fileNames: [path.join(ctx.provider, "virtual-ts.d.mts")],
        fileInfos: ["unit-version"],
      }),
    );
    assert.throws(() =>
      observeNoSdkDependencies(ctx.cache, sdkNames, path.join(ctx.root, "wrong")),
    );
  } finally {
    ctx.cleanup();
  }
});
test("project/cache/input ancestry permits exactly one role SDK and rejects nearer or ambient installs", () => {
  const ctx = context(inspections.layout);
  try {
    assertIsolatedEvidenceRoot(path.join(ctx.root, "isolated/evidence"), ctx.root, [
      path.join(ctx.root, "checkout"),
    ]);
    assert.throws(() =>
      assertIsolatedEvidenceRoot(path.join(ctx.root, "checkout/evidence"), ctx.root, [
        path.join(ctx.root, "checkout"),
      ]),
    );
    assert.throws(() => assertIsolatedEvidenceRoot(path.dirname(ctx.root), ctx.root, []));
    inspectSdkIsolation(
      ctx.project,
      plan.workloads["sdk-prop-checker-consumer"]!.expectedCheckedFiles,
      ctx.cache,
      ctx.provider,
    );
    assert.throws(() => inspectSdkIsolation(ctx.project, ["src/App.vue"], ctx.cache));
    fs.mkdirSync(path.join(ctx.project, "src/node_modules/vize"), { recursive: true });
    assert.throws(() => inspectSdkIsolation(ctx.project, ["src/App.vue"], ctx.cache, ctx.provider));
    fs.rmSync(path.join(ctx.project, "src/node_modules"), { recursive: true });
    fs.mkdirSync(path.join(ctx.root, "node_modules/vize"), { recursive: true });
    assert.throws(() => inspectSdkIsolation(ctx.project, ["src/App.vue"], ctx.cache, ctx.provider));
  } finally {
    ctx.cleanup();
  }
});
test("source-independent TS6 reference keeps three exact errors and rejects dropped or extra SDK diagnostics", () => {
  const receipt = object(
      readJson(path.join(ROOT, "oracles/sdk-public-consumer-reference-ts6.json")),
    ),
    diagnostics = array(receipt.diagnostics).map(object);
  assert.deepEqual(
    diagnostics.map((row) => [row.line, row.column, row.code]),
    [
      [11, 9, 2322],
      [19, 10, 2322],
      [27, 10, 2322],
    ],
  );
  assert.deepEqual(receipt.credit, { normalCli: false, native: false, performance: false });
  const values = diagnostics.map(
    (row) => `error:${row.line}:${row.column} [TS2322] ${row.message}`,
  );
  const packet: Packet = {
    files: [
      { file: "src/App.vue", diagnostics: [] },
      { file: "src/sdk-consumer.ts", diagnostics: values },
    ],
    programs: plan.workloads["sdk-prop-checker-consumer"]!.expectedPrograms,
    fileCount: 2,
    errorCount: 3,
    warningCount: 0,
  };
  verifySdkDiagnosticLaw(packet, plan.sdkReferenceSha256);
  const missing = structuredClone(packet);
  missing.files[1]!.diagnostics.pop();
  missing.errorCount--;
  assert.throws(() => verifySdkDiagnosticLaw(missing, plan.sdkReferenceSha256));
  const extra = structuredClone(packet);
  extra.files[0]!.diagnostics.push("error:1:1 [TS2307] missing SDK");
  extra.errorCount++;
  assert.throws(() => verifySdkDiagnosticLaw(extra, plan.sdkReferenceSha256));
});
