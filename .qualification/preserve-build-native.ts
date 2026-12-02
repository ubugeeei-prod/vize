/** Rescue a source-owned expected ELF when an observer failed before its ordinary retained copy. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { object, sha } from "./cache-campaign-schema.ts";

export function preserveBuildNative(evidence: string): void {
  const build = join(evidence, "build");
  if (!existsSync(build)) return;
  const root = join(evidence, "preserved-build-native");
  mkdirSync(root, { recursive: true });
  const results = [];
  for (const name of readdirSync(build).filter((name) => name.endsWith(".expected-native.json"))) {
    const expected: unknown = JSON.parse(readFileSync(join(build, name), "utf8"));
    object(expected, "expected build target");
    assert(expected.role === "base" || expected.role === "head");
    assert(typeof expected.targetDir === "string" && typeof expected.binary === "string");
    assert.equal(expected.binary, join(expected.targetDir, "ci-opt", "vize"));
    if (!existsSync(expected.binary)) continue;
    const observedPath = join(build, `${expected.role}.json.observed-native.json`);
    let validCopy = false;
    try {
      const observed: unknown = JSON.parse(readFileSync(observedPath, "utf8"));
      object(observed, "observed native image");
      object(observed.retained, "native image reference");
      const path = join(build, "native", expected.role);
      assert.equal(observed.retained.path, path);
      const bytes = readFileSync(path);
      validCopy =
        observed.retained.bytes === bytes.length && observed.retained.sha256 === sha(bytes);
    } catch {
      /* Keep the original target; retry copying to a separate rescue image. */
    }
    if (validCopy) continue;
    const before = statSync(expected.binary, { bigint: true }),
      bytes = readFileSync(expected.binary),
      after = statSync(expected.binary, { bigint: true });
    assert.equal(before.size, after.size);
    assert.equal(before.mtimeNs, after.mtimeNs);
    assert.equal(BigInt(bytes.length), before.size);
    const path = join(root, `${expected.role}.bin`);
    writeFileSync(path, bytes, { flag: "wx" });
    results.push({
      expected,
      retained: { path, bytes: bytes.length, sha256: sha(bytes) },
      interpretation: "rescued observed bytes only; no source/profile/performance admission",
    });
  }
  writeFileSync(join(root, "index.json"), JSON.stringify(results, null, 2) + "\n", { flag: "wx" });
}
