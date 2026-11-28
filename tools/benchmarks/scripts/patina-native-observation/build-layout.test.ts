import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { dependencyDirectories } from "./build.ts";

// File fixtures test lookup/custody only; no crate metadata or compile credit.
await test("dependency lookup follows actual flat and isolated Cargo artifacts, including proc macros", () => {
  const root = mkdtempSync(join(os.tmpdir(), "patina-cargo-layout-"));
  try {
    const file = (path: string) => {
      const result = join(root, path);
      mkdirSync(dirname(result), { recursive: true });
      writeFileSync(result, "path fixture");
      return result;
    };
    const flat = file("release/deps/libold-hash.rlib");
    const isolated = file("release/build/new/hash/out/libnew-hash.rlib");
    const macro = file("release/build/derive/hash/out/libderive-hash.so");
    const combined = file("release/build/fresco/hash/out/libfresco-hash.rlib");
    const artifact = (kind: string | string[], filenames: string[]) => ({
      reason: "compiler-artifact",
      target: { kind: Array.isArray(kind) ? kind : [kind] },
      filenames,
    });
    assert.deepEqual(
      dependencyDirectories(
        [
          artifact("lib", [flat, isolated]),
          artifact("lib", [flat]),
          artifact("proc-macro", [macro]),
          artifact("bin", [file("release/ignored-binary")]),
          artifact(
            ["cdylib", "rlib"],
            [combined, file("release/build/fresco/hash/out/libfresco-hash.so")],
          ),
        ],
        root,
      ),
      [flat, isolated, macro, combined].map((path) => dirname(realpathSync(path))).sort(),
    );
    assert.throws(() => dependencyDirectories([], root));

    const target = join(root, "owned");
    mkdirSync(target);
    assert.throws(() => dependencyDirectories([artifact("lib", [flat])], target), /foreign/u);
    const link = join(target, "foreign.rlib");
    symlinkSync(flat, link);
    assert.throws(() => dependencyDirectories([artifact("lib", [link])], target), /foreign/u);
    assert.throws(() =>
      dependencyDirectories([artifact("lib", [join(target, "missing.rlib")])], target),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
