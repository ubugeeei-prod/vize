/** Retain actual native cache bytes before the reviewed owner disposes its roots. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import type { ObservationCache } from "./pr-performance-invocation-cache.ts";
import { fatalUtf8, jsonValue, object, strings } from "./tsrx-cli-schema.ts";

export function nativeCache(cache: ObservationCache, destination?: string) {
  const entries: { root: string; path: string; bytes: Buffer; name: string }[] = [];
  const files: {
    root: string;
    path: string;
    bytes: number;
    sha256: string;
    key: string | null;
    native: boolean;
  }[] = [];
  const roots = {
    VIZE_CANON_CACHE_ROOT: cache.env.VIZE_CANON_CACHE_ROOT,
    XDG_CACHE_HOME: cache.env.XDG_CACHE_HOME,
    TMPDIR: cache.env.TMPDIR,
  };
  for (const [name, root] of Object.entries(roots)) {
    const walk = (directory: string): void => {
      for (const entry of readdirSync(directory).sort()) {
        const path = join(directory, entry),
          info = lstatSync(path);
        if (info.isSymbolicLink()) continue;
        if (info.isDirectory()) walk(path);
        else if (info.isFile() && entry.endsWith(".tsbuildinfo")) {
          const bytes = readFileSync(path),
            local = relative(root, path).split(sep).join("/");
          if (destination) {
            const target = join(destination, name, local);
            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, bytes);
          }
          entries.push({ root: name, path: local, bytes, name: entry });
        }
      }
    };
    walk(root);
  }
  // Retain every raw cache member before validating any one member. A malformed
  // first file must not discard the other native evidence during owner cleanup.
  for (const { root, path, bytes, name } of entries) {
    const value: unknown = JSON.parse(fatalUtf8(bytes));
    object(value, "actual native cache must be JSON");
    let key: string | null = null;
    const native = !name.endsWith(".receipt.tsbuildinfo");
    if (!native) {
      assert(typeof value.key === "string" && value.key.length > 0, "native receipt key required");
      key = value.key;
    } else {
      assert.equal(value.version, "7.0.2", "pinned Corsa buildinfo required");
      strings(value.fileNames, "native fileNames required");
      assert(value.fileNames.length > 0 && Array.isArray(value.fileInfos));
      assert.equal(value.fileInfos.length, value.fileNames.length);
      assert(
        Array.isArray(value.semanticDiagnosticsPerFile) &&
          value.semanticDiagnosticsPerFile.length > 0,
      );
      object(value.options, "native compiler options required");
      assert(jsonValue(value), "complete finite native buildinfo required");
    }
    files.push({
      root,
      path,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      key,
      native,
    });
  }
  return files;
}

export function requireNativeCache(files: ReturnType<typeof nativeCache>): void {
  const receipts = files.filter((file) => file.key !== null),
    native = files.filter((file) => file.native);
  assert(receipts.length > 0, "actual nonempty native receipt required");
  assert(native.length > 0, "actual Corsa buildinfo required");
  for (const receipt of receipts) {
    const infoPath = receipt.path.replace(/\.receipt\.tsbuildinfo$/u, ".tsbuildinfo");
    assert(
      native.some((file) => file.root === receipt.root && file.path === infoPath),
      "each receipt must own actual buildinfo",
    );
  }
}
