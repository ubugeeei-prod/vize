/** One explicit authenticated addon, one fixed case, one compile call. No orchestration. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { captureOwnGraph } from "./packet.ts";

const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
function record(value: unknown): asserts value is Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
}
function pinnedJson(file: string, sha256: string): unknown {
  assert.match(sha256, /^[0-9a-f]{64}$/);
  const bytes = fs.readFileSync(file);
  assert.equal(hash(bytes), sha256);
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}
function argsOf(args: readonly string[]) {
  const names = new Set([
    "plan",
    "plan-sha256",
    "admission",
    "admission-sha256",
    "image",
    "image-id",
    "case-id",
    "output",
  ]);
  const values = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    assert.ok(flag?.startsWith("--"), "named CLI flags required");
    const name = flag.slice(2);
    const value = args[i + 1];
    assert.ok(
      name && names.has(name) && value && !values.has(name),
      "exact named CLI inputs required",
    );
    values.set(name, value);
  }
  assert.equal(values.size, names.size);
  return (name: string) => {
    const value = values.get(name);
    assert.ok(value);
    return value;
  };
}

export function runActor(args: readonly string[]) {
  const arg = argsOf(args);
  assert.ok(path.isAbsolute(arg("output")), "explicit absolute output path required");
  const receipt: Record<string, unknown> = {
    schema: "vize.jsx-root-compat.single-native-packet",
    version: 1,
    imageId: arg("image-id"),
    caseId: arg("case-id"),
    planSha256: arg("plan-sha256"),
    admissionSha256: arg("admission-sha256"),
    host: { node: process.version, platform: process.platform, arch: process.arch },
    phase: "authentication",
    outcome: "unexecuted",
    compileCalls: 0,
  };
  try {
    const plan = pinnedJson(arg("plan"), arg("plan-sha256"));
    record(plan);
    record(plan.host);
    assert.equal(plan.schema, "vize.jsx-root-compat.two-image-plan");
    assert.equal(plan.version, 1);
    assert.equal(process.version, plan.host.node);
    assert.equal(process.platform, plan.host.platform);
    assert.equal(process.arch, plan.host.arch);
    assert.ok(Array.isArray(plan.images) && plan.images.length === 2);
    assert.ok(Array.isArray(plan.sources) && plan.sources.length === 4);
    assert.ok(Array.isArray(plan.cases) && plan.cases.length === 16);
    const images = plan.images.filter((image) => {
      record(image);
      return image.id === arg("image-id");
    });
    assert.equal(images.length, 1);
    const image: unknown = images[0];
    record(image);
    const cases = plan.cases.filter((row) => {
      record(row);
      return row.id === arg("case-id");
    });
    assert.equal(cases.length, 1);
    const row: unknown = cases[0];
    record(row);
    record(row.options);
    const sources = plan.sources.filter((source) => {
      record(source);
      return source.id === row.sourceId;
    });
    assert.equal(sources.length, 1);
    const input: unknown = sources[0];
    record(input);
    assert.equal(typeof input.source, "string");
    const source = input.source as string;
    receipt.input = {
      sourceId: input.id,
      source,
      sourceSha256: hash(source),
      options: captureOwnGraph(row.options),
    };

    // The outer controller must authenticate the original archive/receipt first.
    // This actor verifies the pinned admission and physical addon, never a wrapper.
    const admission = pinnedJson(arg("admission"), arg("admission-sha256"));
    record(admission);
    assert.equal(admission.schema, 1);
    assert.equal(admission.sourceRevision, image.sourceRef);
    for (const key of ["sourceTree", "artifactId", "archiveSha256"])
      assert.equal(admission[key], image[key]);
    assert.equal(admission.imageId, image.id);
    assert.equal(admission.physicalExportPending, true);
    assert.equal(typeof admission.expectedToken, "string");
    assert.ok(admission.expectedToken);
    assert.equal(typeof admission.imageSha256, "string");
    assert.match(admission.imageSha256 as string, /^[0-9a-f]{64}$/);
    assert.equal(typeof admission.receiptSha256, "string");
    assert.match(admission.receiptSha256 as string, /^[0-9a-f]{64}$/);
    assert.ok(
      typeof admission.imageBytes === "number" &&
        Number.isSafeInteger(admission.imageBytes) &&
        admission.imageBytes > 0,
    );
    const explicitPath = arg("image");
    assert.equal(explicitPath, admission.addon);
    assert.ok(path.isAbsolute(explicitPath) && path.extname(explicitPath) === ".node");
    const physicalPath = fs.realpathSync(explicitPath);
    assert.ok(fs.statSync(physicalPath).isFile());
    const bytes = fs.readFileSync(physicalPath);
    assert.equal(bytes.length, admission.imageBytes);
    assert.equal(hash(bytes), admission.imageSha256);
    const require = createRequire(import.meta.url);
    const loadedAddons = () => Object.keys(require.cache).filter((file) => file.endsWith(".node"));
    assert.equal(loadedAddons().length, 0, "one fresh process, no previously loaded addon");
    const native: unknown = require(physicalPath);
    record(native);
    assert.equal(typeof native.compileJsx, "function");
    assert.equal(typeof native.getNativeBuildToken, "function");
    const compile = native.compileJsx as (source: string, options: unknown) => unknown;
    const token = native.getNativeBuildToken as () => unknown;
    assert.equal(token(), admission.expectedToken);
    assert.deepEqual(
      loadedAddons().map((file) => fs.realpathSync(file)),
      [physicalPath],
    );
    receipt.identity = {
      imageId: admission.imageId,
      sourceRevision: admission.sourceRevision,
      sourceTree: admission.sourceTree,
      artifactId: admission.artifactId,
      archiveSha256: admission.archiveSha256,
      receiptSha256: admission.receiptSha256,
      expectedToken: admission.expectedToken,
      explicitPath,
      physicalPath,
      imageBytes: bytes.length,
      imageSha256: hash(bytes),
      physicalExportsVerified: true,
      exportOwnKeys: captureOwnGraph(Reflect.ownKeys(native)),
    };
    receipt.phase = "compile";
    receipt.compileCalls = 1;
    let actual: unknown;
    try {
      actual = compile(source, row.options);
      receipt.outcome = "returned";
    } catch (error) {
      actual = error;
      receipt.outcome = "threw";
    }
    receipt.phase = "capture";
    receipt.packet = captureOwnGraph(actual);
    receipt.optionsAfter = captureOwnGraph(row.options);
    receipt.phase = "post-identity";
    assert.equal(token(), admission.expectedToken);
    assert.equal(hash(fs.readFileSync(physicalPath)), admission.imageSha256);
    assert.deepEqual(
      loadedAddons().map((file) => fs.realpathSync(file)),
      [physicalPath],
    );
    receipt.phase = "complete";
    if (receipt.outcome === "threw") process.exitCode = 1;
  } catch (error) {
    receipt.failure = captureOwnGraph(error);
    process.exitCode = 1;
  }
  fs.writeFileSync(arg("output"), JSON.stringify(receipt, null, 2) + "\n", { flag: "wx" });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  runActor(process.argv.slice(2));
