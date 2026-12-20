import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// A missing glibc report is insufficient to claim musl. Retain the mapped
// interpreter path from each worker, including the independent replay.
export function nativeLibc(): { glibc: string | null; muslLoader?: string } {
  const report = process.report.getReport() as { header: { glibcVersionRuntime?: string } };
  const glibc = report.header.glibcVersionRuntime ?? null;
  if (process.platform !== "linux" || glibc) return { glibc };
  const loader = readFileSync("/proc/self/maps", "utf8").match(
    /\s(\/lib\/ld-musl-(?:x86_64|aarch64)\.so\.1)$/mu,
  )?.[1];
  assert.ok(loader, "missing Linux runtime identity");
  return { glibc, muslLoader: loader };
}

export function verifyNativeLibc(
  platform: { libc: string; architecture: string },
  report: ReturnType<typeof nativeLibc>,
) {
  if (platform.libc === "musl") {
    const arch = platform.architecture === "arm64" ? "aarch64" : "x86_64";
    assert.equal(report.muslLoader, "/lib/ld-musl-" + arch + ".so.1");
  } else {
    assert.equal(report.muslLoader, undefined);
  }
  if (platform.libc === "glibc") assert.ok(report.glibc, "GNU runtime must be observed");
  else assert.equal(report.glibc, null);
}
