/** Historical normal-addon receipt admission; no Rust/toolchain re-execution. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { join } from "node:path";

export const sha = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
export const utf8 = (bytes: Uint8Array) =>
  new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
export function record(value: unknown): asserts value is Record<string, any> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
}
export function fileHash(file: string): { bytes: number; sha256: string } {
  const fd = openSync(file, "r"),
    buffer = Buffer.allocUnsafe(1024 * 1024),
    hash = createHash("sha256");
  let bytes = 0;
  try {
    for (;;) {
      const count = readSync(fd, buffer, 0, buffer.length, null);
      if (!count) break;
      bytes += count;
      hash.update(buffer.subarray(0, count));
    }
  } finally {
    closeSync(fd);
  }
  return { bytes, sha256: hash.digest("hex") };
}

export function admit(image: Record<string, any>, directory: string) {
  const receiptPath = join(directory, "build-receipt.json");
  assert(statSync(receiptPath).size <= 32 * 1024 * 1024);
  const receiptBytes = readFileSync(receiptPath),
    receipt: unknown = JSON.parse(utf8(receiptBytes));
  record(receipt);
  assert.equal(receipt.schema, "vize.public-native-formatter-build");
  assert.equal(receipt.version, 2);
  assert.deepEqual(receipt.source, image.sourceIdentity);
  record(receipt.environment);
  assert.deepEqual(Object.keys(receipt.environment), ["before", "after"]);
  assert.deepEqual(receipt.environment.before, receipt.environment.after);
  assert.deepEqual(Object.keys(receipt.environment.before), [
    "CARGO",
    "CARGO_TARGET_DIR",
    "CARGO_BUILD_TARGET",
    "CARGO_BUILD_JOBS",
    "RUSTFLAGS",
    "CARGO_ENCODED_RUSTFLAGS",
    "CC",
    "CXX",
    "SDKROOT",
  ]);
  assert(
    Object.values(receipt.environment.before).every(
      (value) => value === null || typeof value === "string",
    ),
  );
  record(receipt.process);
  assert.equal(receipt.process.exitStatus, 0);
  assert.equal(receipt.process.signal, null);
  assert.equal(receipt.process.error, null);
  const streams: Record<string, { bytes: number; sha256: string }> = {};
  for (const stream of ["stdout", "stderr"]) {
    record(receipt.process[stream]);
    assert.equal(typeof receipt.process[stream].base64, "string");
    const raw = readFileSync(join(directory, `cargo.${stream}.bin`));
    assert(raw.length <= 32 * 1024 * 1024);
    assert(raw.equals(Buffer.from(receipt.process[stream].base64, "base64")));
    assert.equal(sha(raw), receipt.process[stream].sha256);
    streams[stream] = { bytes: raw.length, sha256: sha(raw) };
  }
  const messages: Record<string, any>[] = utf8(readFileSync(join(directory, "cargo.stdout.bin")))
    .split("\n")
    .flatMap((line) => {
      let value: unknown;
      try {
        value = JSON.parse(line);
      } catch {
        return [];
      }
      record(value);
      return [value];
    });
  const finished = messages.filter((row) => row.reason === "build-finished");
  assert.equal(finished.length, 1);
  assert.equal(finished[0]?.success, true);
  const emitted = messages.filter(
    (row) =>
      row.reason === "compiler-artifact" &&
      row.target?.name === "vize_vitrine" &&
      row.target?.kind?.includes("cdylib"),
  );
  assert.equal(emitted.length, 1);
  const cargo = emitted[0];
  record(cargo);
  assert.deepEqual(receipt.emitted.cargo, cargo);
  assert.deepEqual(cargo.features, ["default", "glyph", "legacy", "napi"]);
  assert.equal(cargo.fresh, false);
  assert.deepEqual(cargo.profile, {
    opt_level: "0",
    debuginfo: "line-tables-only",
    debug_assertions: true,
    overflow_checks: true,
    test: false,
  });
  assert.equal(typeof cargo.target.src_path, "string");
  const suffix = "/crates/vize_vitrine/src/lib.rs";
  assert(cargo.target.src_path.startsWith("/") && cargo.target.src_path.endsWith(suffix));
  const nativeDir = cargo.target.src_path.slice(0, -suffix.length) + "/npm/native";
  assert.deepEqual(receipt.process.command, [
    "pnpm",
    "exec",
    "napi",
    "build",
    "--platform",
    "--manifest-path",
    "../../crates/vize_vitrine/Cargo.toml",
    "-p",
    "vize_vitrine",
    "--features",
    "napi,legacy",
    "--output-dir",
    nativeDir + "/.artifacts/native",
    "--no-js",
    "--",
    "--message-format=json-render-diagnostics",
    "--locked",
    "--config",
    'profile.dev.debug="line-tables-only"',
  ]);
  const libraries = cargo.filenames.filter(
    (file: unknown) => typeof file === "string" && file.endsWith("/libvize_vitrine.so"),
  );
  assert.equal(libraries.length, 1);
  assert.equal(receipt.emitted.filename, libraries[0]);
  const scripts = messages.filter(
    (row) =>
      row.reason === "build-script-executed" &&
      String(row.package_id).includes("/crates/vize_vitrine#"),
  );
  assert.equal(scripts.length, 1);
  const tokens = scripts
    .flatMap((row) => row.env)
    .filter((pair) => Array.isArray(pair) && pair[0] === "VIZE_NATIVE_BUILD_TOKEN");
  assert.equal(tokens.length, 1);
  const token = tokens[0]?.[1];
  assert.equal(typeof token, "string");
  assert.match(token, /^[a-f0-9]{32}$/u);
  const sourceIds = scripts
    .flatMap((row) => row.env)
    .filter((pair) => Array.isArray(pair) && pair[0] === "VIZE_PLUGIN_HOST_BUILD_ID");
  assert.equal(sourceIds.length, 1);
  assert(String(sourceIds[0]?.[1]).startsWith(image.sourceIdentity.head + ":"));
  assert.equal(receipt.generated.name, "vize-vitrine.linux-x64-gnu.node");
  assert.equal(
    receipt.frozen.path,
    nativeDir + "/.artifacts/native/formatter-history/formatter-observe.node",
  );
  const addon = join(directory, "formatter-observe.node"),
    imageBytes = fileHash(addon);
  assert.equal(imageBytes.sha256, receipt.generated.sha256);
  assert.equal(imageBytes.sha256, receipt.frozen.sha256);
  const fd = openSync(addon, "r"),
    magic = Buffer.alloc(4);
  try {
    assert.equal(readSync(fd, magic), 4);
  } finally {
    closeSync(fd);
  }
  assert(magic.equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])));
  record(receipt.toolchain);
  record(receipt.toolchain.provider);
  record(receipt.toolchain.after);
  assert.equal(receipt.toolchain.after.phase, "producer-after-build");
  assert.equal(receipt.toolchain.after.qualified, true);
  assert.deepEqual(receipt.toolchain.after.images, receipt.toolchain.provider.before);
  assert.equal(receipt.toolchain.node, "v24.14.0");
  return {
    schema: 1,
    imageId: image.id,
    sourceRevision: image.sourceIdentity.head,
    sourceTree: image.sourceIdentity.tree,
    artifactId: image.artifactId,
    archiveSha256: image.archiveSha256,
    receiptSha256: sha(receiptBytes),
    addon,
    imageSha256: imageBytes.sha256,
    imageBytes: imageBytes.bytes,
    expectedToken: token,
    physicalExportPending: true,
    streams,
    producerProfile: cargo.profile,
    limitation:
      "Historical normal opt0 addon only; original full build receipt authenticated from pinned ZIP, no new Rust/toolchain/performance credit",
  };
}
