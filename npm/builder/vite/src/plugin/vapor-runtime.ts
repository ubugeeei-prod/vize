import { createRequire } from "node:module";
import path from "node:path";

/** Vue changed createIf within the 3.6 RC series. Keep earlier compilers on
 * their callback ABI when a project has no resolvable Vue package. */
export function resolveVaporIndexedIf(root: string): boolean {
  try {
    const require = createRequire(path.resolve(root, "package.json"));
    const { version } = require("vue/package.json") as { version: string };
    return usesIndexedIf(version);
  } catch {
    return false;
  }
}

export function usesIndexedIf(version: string): boolean {
  if (/^[4-9]\.\d/.test(version)) return true;
  const match = /^3\.(\d+)\.(\d+)(?:-([^+]+))?(?:\+.*)?$/.exec(version);
  if (!match) return false;
  const [, minor, patch, pre] = match;
  if (Number(minor) !== 6) return Number(minor) > 6;
  if (Number(patch) > 0 || !pre) return true;
  const rc = /^rc\.(\d+)$/.exec(pre);
  return rc !== null && Number(rc[1]) >= 20;
}
