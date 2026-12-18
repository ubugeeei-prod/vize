import { createRequire } from "node:module";
import path from "node:path";

const testRequire = createRequire(new URL("../package.json", import.meta.url));
const supported = /^(?:darwin|linux|win32)-(?:arm64|x64)$/u;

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
  const manifest = testRequire.resolve(`@typescript/typescript-${target}/package.json`);
  return path.join(path.dirname(manifest), "lib", platform === "win32" ? "tsc.exe" : "tsc");
}
