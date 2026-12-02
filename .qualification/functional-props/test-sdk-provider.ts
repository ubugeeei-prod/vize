/** SDK provider guards only: no Cargo, normal CLI, product checker or timing. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ROOT, array, object, parseJson, readJson, sha } from "./protocol.ts";
import {
  assertSdkSnapshot,
  safeDeclaration,
  validateAbi,
  verifySdkProvider,
} from "./sdk-provider.ts";
import { verifySdkResolution } from "./sdk-resolution.ts";
import { parseSourceBindings } from "./source-bindings.ts";
import { context, inspections, plan, ts, vue } from "./test-support-sdk.ts";

test("inspection source blobs preserve all four exact ABI closures and eighteen declarations", () => {
  for (const snapshot of Object.values(inspections)) {
    assertSdkSnapshot(snapshot);
    assert.equal(snapshot.identity.modules.length, 4);
    assert.equal(snapshot.declarations.length, 18);
    const ctx = context(snapshot);
    try {
      verifySdkProvider(ctx.project, snapshot);
      assert.deepEqual(
        fs.readFileSync(path.join(ctx.provider, "package.json")),
        snapshot.manifest.data,
      );
      verifySdkResolution(ctx.project, snapshot, vue, ts);
    } finally {
      ctx.cleanup();
    }
  }
  assert.equal(
    inspections.baseline.declarations.reduce((sum, row) => sum + row.bytes, 0),
    135452,
  );
  assert.equal(
    inspections.layout.declarations.reduce((sum, row) => sum + row.bytes, 0),
    135478,
  );
});
test("ABI guards reject partial graphs, export rewrites, escaping paths and contradictory hashes", () => {
  const snapshot = inspections.layout;
  const mutations: ((abi: Record<string, unknown>) => void)[] = [
    (abi) => {
      abi.modules = array(abi.modules).filter((value) => object(value).subpath === "./virtual-ts");
    },
    (abi) => {
      array(abi.modules).pop();
    },
    (abi) => {
      object(array(abi.modules)[3]).files = [];
    },
    (abi) => {
      const files = array(object(array(abi.modules)[0]).files);
      files.push(files[0]);
    },
    (abi) => {
      object(array(object(array(abi.modules)[1]).files)[0]).sha256 = "0".repeat(64);
    },
    (abi) => {
      object(array(object(array(abi.modules)[0]).files)[0]).path = "../escape.d.ts";
    },
    (abi) => {
      object(array(object(array(abi.modules)[0]).files)[0]).path = "index.js";
    },
  ];
  for (const mutate of mutations) {
    const abi = object(parseJson(snapshot.abi.data.toString("utf8")));
    mutate(abi);
    assert.throws(() => validateAbi(snapshot.manifest.data, Buffer.from(JSON.stringify(abi))));
  }
  const manifest = object(parseJson(snapshot.manifest.data.toString("utf8")));
  object(object(object(manifest.exports)["./virtual-ts"]).import).types = "./virtual-ts.d.ts";
  assert.throws(() => validateAbi(Buffer.from(JSON.stringify(manifest)), snapshot.abi.data));
  for (const file of [
    "/absolute.d.ts",
    "../escape.d.ts",
    "generated/../escape.d.ts",
    "generated\\escape.d.ts",
    "index.js",
  ])
    assert.throws(() => safeDeclaration(file));
});
test("provider byte, mode, presence, symlink and wrong-role mutations cannot be admitted", () => {
  const snapshot = inspections.layout,
    ctx = context(snapshot);
  try {
    assert.throws(() => verifySdkProvider(ctx.project, inspections.baseline));
    const file = snapshot.declarations.find((row) =>
        row.path.endsWith("virtual-ts-raw-props.d.ts"),
      )!,
      target = path.join(ctx.provider, "virtual-ts-raw-props.d.ts");
    fs.appendFileSync(target, "\n");
    assert.throws(() => verifySdkProvider(ctx.project, snapshot));
    fs.writeFileSync(target, file.data);
    fs.chmodSync(target, 0o755);
    assert.throws(() => verifySdkProvider(ctx.project, snapshot));
    fs.chmodSync(target, 0o644);
    fs.unlinkSync(target);
    assert.throws(() => verifySdkProvider(ctx.project, snapshot));
    const foreign = path.join(ctx.root, "foreign.d.ts");
    fs.writeFileSync(foreign, file.data);
    fs.symlinkSync(foreign, target);
    assert.throws(() => verifySdkProvider(ctx.project, snapshot));
    fs.unlinkSync(target);
    fs.writeFileSync(target, file.data);
    fs.writeFileSync(path.join(ctx.provider, "extra.d.ts"), "declare const extra: unknown;\n");
    assert.throws(() => verifySdkProvider(ctx.project, snapshot));
    assert.throws(() =>
      assertSdkSnapshot({ ...snapshot, declarations: snapshot.declarations.slice(1) }),
    );
  } finally {
    ctx.cleanup();
  }
});
test("real Bundler ESM resolution selects d.mts and refuses forced conditions or a foreign Vue peer", () => {
  const ctx = context(inspections.layout);
  try {
    verifySdkResolution(ctx.project, inspections.layout, vue, ts);
    const configPath = path.join(ctx.project, "tsconfig.json"),
      original = fs.readFileSync(configPath);
    const config = object(parseJson(original.toString("utf8")));
    object(config.compilerOptions).paths = { "vize/virtual-ts": ["foreign.d.ts"] };
    fs.writeFileSync(configPath, JSON.stringify(config));
    assert.throws(() => verifySdkResolution(ctx.project, inspections.layout, vue, ts));
    fs.writeFileSync(configPath, original);
    const foreign = path.join(ctx.root, "foreign-vue");
    fs.mkdirSync(foreign);
    fs.copyFileSync(path.join(vue, "package.json"), path.join(foreign, "package.json"));
    fs.mkdirSync(path.join(ctx.provider, "node_modules"));
    fs.symlinkSync(foreign, path.join(ctx.provider, "node_modules/vue"), "dir");
    assert.throws(() => verifySdkResolution(ctx.project, inspections.layout, vue, ts));
  } finally {
    ctx.cleanup();
  }
});
test("future legal source and normal CLI packet fields remain null and cannot authorize execution", () => {
  const raw = object(readJson(path.join(ROOT, "plan.json")));
  assert.deepEqual(raw.futureBinarySources, { base: null, head: null });
  assert.deepEqual(object(raw.sdkConsumer).futureSources, { base: null, head: null });
  const workload = object(object(raw.workloads)["sdk-prop-checker-consumer"]);
  assert.deepEqual(workload.expectedFullPackets, { base: null, head: null });
  assert.deepEqual(workload.expectedExitCodes, { base: null, head: null });
  assert.deepEqual(workload.semanticVectors, { base: null, head: null });
  assert.equal(Object.keys(plan.workloads).length, 9);
  const bad = Buffer.from(
    JSON.stringify({
      schema: "vize.reviewedLegalSdkSources.v1",
      reviewed: false,
      status: "draft",
      sources: { base: null, head: null },
      sdkProviders: { base: null, head: null },
    }),
  );
  assert.throws(() => parseSourceBindings(bad, sha(bad)));
  const frozen = object(readJson(path.join(ROOT, "frozen-parent-prep.json")));
  assert.equal(
    sha(fs.readFileSync(path.join(String(frozen.directory), "prep-manifest.json"))),
    frozen.manifestSha256,
  );
  const before = object(readJson(path.join(String(frozen.directory), "plan.json")));
  for (const [id, value] of Object.entries(object(before.workloads)))
    assert.deepEqual(object(raw.workloads)[id], value);
});
