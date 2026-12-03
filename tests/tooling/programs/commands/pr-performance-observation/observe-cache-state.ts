import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function requiredRoot(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing supported root ${name}`);
  return value;
}
const roots = {
  VIZE_CANON_CACHE_ROOT: requiredRoot("VIZE_CANON_CACHE_ROOT"),
  XDG_CACHE_HOME: requiredRoot("XDG_CACHE_HOME"),
  TMPDIR: requiredRoot("TMPDIR"),
  TMP: requiredRoot("TMP"),
  TEMP: requiredRoot("TEMP"),
};
const before = Object.fromEntries(
  [...new Set(Object.values(roots))].map((root) => [root, readdirSync(root)]),
);
const marker = join(roots.VIZE_CANON_CACHE_ROOT, "same-binary-state.json");
const previous = existsSync(marker) ? readFileSync(marker, "utf8") : null;
writeFileSync(marker, "cached");
process.stdout.write(JSON.stringify({ roots, before, previous, home: process.env.HOME }) + "\n");
