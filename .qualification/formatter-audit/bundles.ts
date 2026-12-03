/** Entire small original bundles, with explicit per-body and total retention caps. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  assertFormatterInputManifest,
  assertFormatterGlobalWrapper,
} from "../formatter-runtime-schema.ts";
import {
  assertFormatterPreparationManifest,
  FORMATTER_EXTRA_FILE_PATHS,
  FORMATTER_FROZEN_ROLE_PATHS,
} from "../formatter-preparation-schema.ts";
import { SOURCES } from "../registration/prepare-registration.ts";
import { consumeZipMember, digest, type FileDigest } from "./archive.ts";
import type { ZipEntry } from "../../tools/support/compat/github/artifact-payload-zip.ts";

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
export interface Bundle {
  data: Map<string, Buffer>;
  images: Map<string, FileDigest>;
  bytesRetained: number;
}
export async function readBundle(options: {
  zip: string;
  entries: readonly ZipEntry[];
  retain: (name: string) => boolean;
  deadlineMs: number;
  maximumRetainedBytes: number;
}): Promise<Bundle> {
  const data = new Map<string, Buffer>(),
    images = new Map<string, FileDigest>();
  let bytesRetained = 0;
  for (const entry of options.entries) {
    if (entry.name.endsWith("/")) {
      assert.equal(entry.size, 0);
      await consumeZipMember(options.zip, entry, options.deadlineMs);
      continue;
    }
    const retain = options.retain(entry.name);
    if (retain) {
      bytesRetained += entry.size;
      assert(
        bytesRetained <= options.maximumRetainedBytes,
        "registered total protocol materialization bound",
      );
    }
    const result = await consumeZipMember(options.zip, entry, options.deadlineMs, retain);
    images.set(entry.name, result.image);
    if (result.data !== null) data.set(entry.name, result.data);
  }
  return { data, images, bytesRetained };
}
export function originalJson(bundle: Bundle, name: string): unknown {
  const bytes = bundle.data.get(name);
  assert(bytes, `missing entire original ${name}`);
  return JSON.parse(utf8.decode(bytes));
}
export function validateGlobalBundle(bundle: Bundle, campaignRoot: string) {
  assert.deepEqual([...bundle.images.keys()].sort(), [
    "SHA256SUMS",
    "manifest.json",
    "registration.json",
  ]);
  const wrapped = originalJson(bundle, "registration.json");
  assertFormatterGlobalWrapper(wrapped);
  const manifest = originalJson(bundle, "manifest.json");
  assertFormatterPreparationManifest(
    manifest,
    wrapped.registration,
    "85ee3033428e1b1e46d7708f28fe2ce9712ffdc0",
  );
  assert.equal(
    digest(bundle.data.get("manifest.json")!),
    wrapped.registration.freezeManifestSha256,
  );
  assert.deepEqual(manifest.pipeline.sources, SOURCES);
  for (const [role, binding] of Object.entries(manifest.frozenFiles)) {
    const path = Object.entries(FORMATTER_FROZEN_ROLE_PATHS).find(([name]) => name === role)?.[1];
    assert(path);
    const bytes = readFileSync(join(campaignRoot, path));
    assert.equal(bytes.length, binding.bytes);
    assert.equal(digest(bytes), binding.sha256, "exact original executed source differs");
  }
  for (const [role, binding] of Object.entries(
    manifest.correctnessAndWorkloadProtocol.additionalExecutedFiles,
  )) {
    const path = Object.entries(FORMATTER_EXTRA_FILE_PATHS).find(([name]) => name === role)?.[1];
    assert(path);
    const bytes = readFileSync(join(campaignRoot, path));
    assert.equal(bytes.length, binding.bytes);
    assert.equal(digest(bytes), binding.sha256, "exact original executed source differs");
  }
  const sums = bundle.data.get("SHA256SUMS");
  assert(sums);
  assert.equal(
    utf8.decode(sums),
    `${bundle.images.get("manifest.json")!.sha256}  manifest.json\n${bundle.images.get("registration.json")!.sha256}  registration.json\n`,
  );
  return {
    registration: wrapped.registration,
    manifest,
    registrationSha256: digest(bundle.data.get("registration.json")!),
  };
}
export function validateInputBundle(
  bundle: Bundle,
  expectedManifestHash: string,
  providerHash: string,
) {
  const manifestBytes = bundle.data.get("manifest.json");
  assert(manifestBytes);
  assert.equal(digest(manifestBytes), expectedManifestHash);
  const manifest = originalJson(bundle, "manifest.json");
  assertFormatterInputManifest(manifest);
  assert.equal(manifest.vue.inventory.sha256, providerHash);
  const expected = new Map<string, FileDigest>();
  for (const [workload, context] of Object.entries(manifest.corpora))
    for (const file of context.inventory.files)
      expected.set(`${workload}/${file.path}`, { bytes: file.bytes, sha256: file.sha256 });
  for (const file of manifest.vue.inventory.files)
    expected.set(`provider/vue/${file.path}`, { bytes: file.bytes, sha256: file.sha256 });
  expected.set("manifest.json", { bytes: manifestBytes.length, sha256: digest(manifestBytes) });
  assert.deepEqual(
    bundle.images,
    expected,
    "original complete2-corpus/provider source bundle differs",
  );
  return { files: expected.size, manifest };
}
