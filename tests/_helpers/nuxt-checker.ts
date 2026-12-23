import { recordChecker } from "./record-checker.ts";
import { createRequire } from "node:module";
import path from "node:path";

const testRequire = createRequire(new URL("../package.json", import.meta.url));
const supported = /^(?:darwin|linux|win32)-(?:arm64|x64)$/u;

// Nuxt snapshots use their own pin for x64/arm64 Linux, macOS and Windows.
// Other hosts can opt in with CORSA_BIN; never silently use the shared checker,
// because its diagnostics differ from the Nuxt snapshot.
export function resolveNuxtChecker(
  override = process.env.CORSA_BIN,
  platform = process.platform,
  arch = process.arch,
): string {
  if (override) return path.resolve(override);

  const target = `${platform}-${arch}`;
  if (!supported.test(target)) {
    throw new Error(`No Nuxt checker is pinned for ${target}; set CORSA_BIN explicitly.`);
  }
  const manifest = testRequire.resolve(`nuxt-checker-${target}/package.json`);
  return recordChecker(path.join(path.dirname(manifest), "lib", "tsc"), "nuxt");
}
