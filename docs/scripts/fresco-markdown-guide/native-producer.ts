/** Bind the current compiler process to the existing source-built native image receipt. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

interface NativeReceipt {
  schema: "vize.native-image-build-token.v1";
  source: string;
  runId: string;
  runAttempt: string;
  node: string;
  platform: string;
  arch: string;
  identity: { kind: "native"; token: string };
  binary: { filename: string; bytes: number; sha256: string };
  sourceFiles: Record<string, string>;
}

/** Narrow parsed receipt and module objects without admitting arrays. */
export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** A package version or an unrelated source receipt cannot authorize this compiler. */
export function requireNativeReceipt(
  value: unknown,
  source: string,
): asserts value is NativeReceipt {
  assert.ok(object(value));
  assert.equal(value.schema, "vize.native-image-build-token.v1");
  assert.match(source, /^[0-9a-f]{40}$/u);
  assert.equal(value.source, source);
  for (const key of ["runId", "runAttempt"] as const) {
    assert.ok(typeof value[key] === "string");
    assert.match(value[key], /^[1-9][0-9]*$/u);
  }
  for (const key of ["node", "platform", "arch"] as const)
    assert.ok(typeof value[key] === "string" && value[key].length > 0);
  assert.ok(object(value.identity));
  assert.equal(value.identity.kind, "native");
  assert.ok(typeof value.identity.token === "string");
  assert.match(value.identity.token, /^[0-9a-f]{32}$/u);
  assert.ok(object(value.binary));
  assert.ok(typeof value.binary.filename === "string");
  assert.equal(basename(value.binary.filename), value.binary.filename);
  assert.match(value.binary.filename, /^vize-vitrine\.[a-z0-9.-]+\.node$/u);
  assert.ok(Number.isSafeInteger(value.binary.bytes) && Number(value.binary.bytes) > 0);
  assert.ok(typeof value.binary.sha256 === "string");
  assert.match(value.binary.sha256, /^[0-9a-f]{64}$/u);
  assert.ok(object(value.sourceFiles) && Object.keys(value.sourceFiles).length > 0);
  for (const digest of Object.values(value.sourceFiles)) {
    assert.ok(typeof digest === "string");
    assert.match(digest, /^[0-9a-f]{64}$/u);
  }
}

export function fileIdentity(filename: string) {
  assert.ok(lstatSync(filename).isFile(), `A regular provider file is required: ${filename}`);
  assert.equal(
    realpathSync(filename),
    filename,
    `Provider must use its physical path: ${filename}`,
  );
  const bytes = readFileSync(filename);
  return {
    filename,
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

/** Record the actual alias-selected package without inferring a version from a peer range. */
export function providerIdentity(entry: string) {
  entry = realpathSync(entry);
  for (let directory = dirname(entry); ; directory = dirname(directory)) {
    const manifest = join(directory, "package.json");
    try {
      const value: unknown = JSON.parse(readFileSync(manifest, "utf8"));
      if (object(value) && typeof value.name === "string" && typeof value.version === "string")
        return {
          name: value.name,
          version: value.version,
          entry: fileIdentity(entry),
          manifest: fileIdentity(manifest),
        };
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    }
    assert.notEqual(dirname(directory), directory, `Missing owning package manifest: ${entry}`);
  }
}

/** Reuse the existing authored-source policy; generated NAPI entry outputs remain recorded. */
export async function compilerSourceIdentity(root: string) {
  const observer = join(root, "npm/native/scripts/formatter-history-ci-build.mjs");
  const module: unknown = await import(pathToFileURL(observer).href);
  assert.ok(object(module) && typeof module.ciSourceIdentity === "function");
  const identity: unknown = module.ciSourceIdentity(join(root, "npm/native"));
  assert.ok(object(identity) && typeof identity.head === "string");
  assert.equal(
    identity.head,
    process.env.GITHUB_SHA,
    "Actual compiler source must match this workflow",
  );
  return { identity, source: identity.head, observer: fileIdentity(observer) };
}

/** Prove the plugin loaded the exact local native image sealed after this source build. */
export function compilerNativeIdentity(root: string, pluginEntry: string, source: string) {
  const requirePlugin = createRequire(pluginEntry);
  const nativeEntry = realpathSync(requirePlugin.resolve("@vizejs/native"));
  const nativeRoot = join(root, "npm/native");
  assert.equal(
    nativeEntry,
    join(nativeRoot, "index.js"),
    "Registry/shared native images cannot qualify this checkout",
  );
  assert.ok(
    !process.env.NAPI_RS_NATIVE_LIBRARY_PATH && !process.env.NAPI_RS_FORCE_WASI,
    "Native overrides cannot qualify the source-built image",
  );
  const receiptFile = join(nativeRoot, ".artifacts/native/build-token-receipt.json");
  const receipt: unknown = JSON.parse(readFileSync(receiptFile, "utf8"));
  requireNativeReceipt(receipt, source);
  assert.equal(receipt.runId, process.env.GITHUB_RUN_ID);
  assert.equal(receipt.runAttempt, process.env.GITHUB_RUN_ATTEMPT);
  assert.equal(receipt.node, process.version);
  assert.equal(receipt.platform, process.platform);
  assert.equal(receipt.arch, process.arch);
  for (const [filename, expected] of Object.entries(receipt.sourceFiles)) {
    const target = resolve(root, filename);
    const location = relative(root, target);
    assert.ok(
      location && location !== ".." && !location.startsWith(`..${sep}`) && !isAbsolute(location),
    );
    assert.equal(
      fileIdentity(target).sha256,
      expected,
      `Native producer source changed: ${filename}`,
    );
  }
  const image = fileIdentity(join(nativeRoot, receipt.binary.filename));
  assert.equal(image.bytes, receipt.binary.bytes);
  assert.equal(image.sha256, receipt.binary.sha256);
  const loaded = [
    ...new Set(
      Object.keys(requirePlugin.cache)
        .filter((filename) => /^vize-vitrine\..+\.node$/u.test(basename(filename)))
        .map((filename) => realpathSync(filename)),
    ),
  ].sort();
  assert.deepEqual(
    loaded,
    [image.filename],
    "The plugin must actually load this one sealed Vize image",
  );
  const native: unknown = requirePlugin("@vizejs/native");
  assert.ok(object(native) && typeof native.getNativeBuildToken === "function");
  assert.equal(native.getNativeBuildToken(), receipt.identity.token);
  const identities: unknown = createRequire(nativeEntry)("./native-binding-identity.js");
  assert.ok(object(identities) && typeof identities.getBindingIdentity === "function");
  assert.deepEqual(identities.getBindingIdentity(native), receipt.identity);
  return {
    receipt,
    receiptFile: fileIdentity(receiptFile),
    image,
    nativeEntry: fileIdentity(nativeEntry),
  };
}

/** Retain the actual generated entry diff alongside its source-policy identity. */
export function generatedNativeDiff(root: string) {
  return execFileSync("git", ["diff", "--binary", "HEAD"], {
    cwd: root,
    maxBuffer: 64 * 1024 * 1024,
  });
}
