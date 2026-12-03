/** Read every original normal-image ZIP byte without running or rewriting ELF. */
import assert from "node:assert/strict";
import { assertPreparedFormatterArtifact } from "../formatter-host-state-schema.ts";
import { object, exactKeys } from "../native-cache/cache-campaign-schema.ts";
import { SOURCES, SOURCE_LOCKS } from "../registration/prepare-registration.ts";
import { consumeZipMember, type FileDigest } from "./archive.ts";
import type { ZipEntry } from "../../tools/support/compat/github/artifact-payload-zip.ts";

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
export function elfIdentity(prefix: Buffer) {
  assert.equal(prefix.length, 64, "whole ELF header required");
  assert.deepEqual(prefix.subarray(0, 7), Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]));
  const type = prefix.readUInt16LE(16),
    machine = prefix.readUInt16LE(18);
  assert(type === 2 || type === 3, "ordinary executable/PIE ELF required");
  assert.equal(machine, 62, "actual Linux x86_64 ELF required");
  assert.equal(prefix.readUInt32LE(20), 1);
  assert.equal(prefix.readUInt16LE(52), 64);
  return { class: 64, byteOrder: "little", type, machine, headerBytes: 64 };
}
export async function auditNormalArchive(options: {
  zip: string;
  entries: readonly ZipEntry[];
  prepared: unknown;
  variant: "base" | "F4" | "F5";
  deadlineMs: number;
  maximumNativeBytes: number;
}) {
  const { prepared, variant } = options;
  assertPreparedFormatterArtifact(prepared, variant);
  object(prepared.files, "complete image file bindings");
  object(prepared.payload, "payload byte binding");
  const names = [
    "vize",
    "build.json",
    "build.json.stdout.jsonl",
    "build.json.stderr.txt",
    "payload.json",
  ];
  assert.deepEqual(
    options.entries.map((e) => e.name).sort(),
    [...names].sort(),
    "whole normal archive has extra/missing files",
  );
  const images = new Map<string, FileDigest>(),
    texts = new Map<string, Buffer>();
  let elf: ReturnType<typeof elfIdentity> | null = null;
  for (const entry of options.entries) {
    const binding: unknown =
      entry.name === "payload.json" ? prepared.payload : prepared.files[entry.name];
    object(binding, "original whole file binding");
    assert(typeof binding.bytes === "number" && typeof binding.sha256 === "string");
    assert.equal(entry.size, binding.bytes);
    if (entry.name === "vize")
      assert(
        entry.size <= options.maximumNativeBytes,
        "actual image exceeds preregistered one-image bound",
      );
    const read = await consumeZipMember(
      options.zip,
      entry,
      options.deadlineMs,
      entry.name !== "vize",
    );
    assert.deepEqual(
      read.image,
      { bytes: binding.bytes, sha256: binding.sha256 },
      "original file differs from pre-B registered bytes",
    );
    images.set(entry.name, read.image);
    if (entry.name === "vize") elf = elfIdentity(read.prefix);
    else {
      assert(read.data);
      texts.set(entry.name, read.data);
    }
  }
  assert(elf);
  const json = (name: string): unknown => {
    const body = texts.get(name);
    assert(body);
    return JSON.parse(utf8.decode(body));
  };
  const payload = json("payload.json");
  object(payload, "original version2 payload");
  exactKeys(
    payload,
    [
      "schema",
      "version",
      "variant",
      "role",
      "source",
      "tree",
      "sourceLocks",
      "buildReceiptBytes",
      "files",
      "compilerRecipe",
      "purpose",
    ],
    "payload keys",
  );
  assert.equal(payload.schema, "vize.normal-cli-qualification-payload");
  assert.equal(payload.version, 2);
  assert.equal(payload.variant, variant);
  assert.equal(payload.role, variant === "base" ? "base" : "head");
  assert.equal(payload.source, SOURCES[variant].sha);
  assert.equal(payload.tree, SOURCES[variant].tree);
  assert.deepEqual(payload.sourceLocks, SOURCE_LOCKS);
  assert.deepEqual(payload.compilerRecipe, prepared.recipe);
  assert.equal(payload.buildReceiptBytes, images.get("build.json")?.bytes);
  assert.equal(
    payload.purpose,
    "normal prebuilt causal sources; no compilation or dependency installation in measurement jobs",
  );
  assert(Array.isArray(payload.files));
  const found = new Set<string>();
  for (const f of payload.files) {
    object(f, "payload image");
    exactKeys(f, ["name", "bytes", "sha256"], "payload file keys");
    assert(typeof f.name === "string" && !found.has(f.name));
    found.add(f.name);
    assert.deepEqual(images.get(f.name), { bytes: f.bytes, sha256: f.sha256 });
  }
  assert.deepEqual([...found].sort(), names.filter((n) => n !== "payload.json").sort());
  const receipt = json("build.json");
  object(receipt, "unchanged original build receipt");
  exactKeys(
    receipt,
    [
      "schemaVersion",
      "role",
      "sourceSha",
      "treeSha",
      "manifests",
      "sourceRoot",
      "targetDir",
      "targetStartedEmpty",
      "binary",
      "binarySha256",
      "binaryBytes",
      "cargoArtifact",
      "compilerEnvironment",
      "allocation",
      "profile",
      "cargo",
      "rustc",
      "startedAt",
      "finishedAt",
    ],
    "whole receipt keys",
  );
  assert.equal(receipt.schemaVersion, 1);
  assert.equal(receipt.role, payload.role);
  assert.equal(receipt.sourceSha, payload.source);
  assert.equal(receipt.treeSha, payload.tree);
  assert.equal(receipt.targetStartedEmpty, true);
  assert.equal(receipt.allocation, false);
  assert.equal(receipt.binarySha256, images.get("vize")?.sha256);
  assert.equal(receipt.binaryBytes, images.get("vize")?.bytes);
  object(prepared.actualSourceInspection, "actual source inspection");
  assert.deepEqual(receipt.manifests, prepared.actualSourceInspection.manifests);
  object(receipt.cargoArtifact, "actual root Cargo artifact");
  exactKeys(
    receipt.cargoArtifact,
    ["executable", "fresh", "packageId", "features"],
    "Cargo artifact keys",
  );
  assert.equal(receipt.cargoArtifact.fresh, false);
  assert.deepEqual(
    {
      cargo: receipt.cargo,
      rustc: receipt.rustc,
      profile: receipt.profile,
      features: receipt.cargoArtifact.features,
      compilerEnvironment: receipt.compilerEnvironment,
    },
    prepared.recipe,
  );
  const log = texts.get("build.json.stdout.jsonl");
  assert(log);
  const text = utf8.decode(log);
  assert(text.endsWith("\n"), "whole Cargo JSONL required");
  const rows: Record<string, unknown>[] = [];
  for (const line of text.slice(0, -1).split("\n")) {
    const value: unknown = JSON.parse(line);
    object(value, "whole Cargo JSONL record");
    rows.push(value);
  }
  const executable = receipt.cargoArtifact.executable;
  const root = rows.filter(
    (row) => row.reason === "compiler-artifact" && row.executable === executable,
  );
  assert.equal(root.length, 1);
  assert.equal(root[0]!.fresh, false);
  assert.equal(root[0]!.package_id, receipt.cargoArtifact.packageId);
  assert.deepEqual(root[0]!.features, receipt.cargoArtifact.features);
  object(receipt.profile, "ordinary build profile");
  assert.deepEqual(root[0]!.profile, receipt.profile.artifact);
  object(root[0]!.target, "actual target");
  assert.equal(root[0]!.target.name, "vize");
  assert.deepEqual(root[0]!.target.kind, ["bin"]);
  assert.deepEqual(
    rows.filter((row) => row.reason === "build-finished").map((row) => row.success),
    [true],
  );
  const stderr = texts.get("build.json.stderr.txt");
  assert(stderr);
  utf8.decode(stderr);
  return {
    status: "PASS",
    scope:
      "complete source-bound original normal-image bytes and actual Cargo root record; no executable invocation",
    variant,
    source: SOURCES[variant],
    elf,
    binary: images.get("vize"),
    wholeFiles: Object.fromEntries(images),
    completeCargoRecords: rows.length,
    productInvoked: false,
    performanceQualified: false,
  };
}
