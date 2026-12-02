import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const names = ["VIZE_CANON_CACHE_ROOT", "XDG_CACHE_HOME", "TMPDIR", "TMP", "TEMP"];
const roots = Object.fromEntries(names.map((name) => [name, process.env[name]]));
const before = Object.fromEntries(
  [...new Set(Object.values(roots))].map((root) => [root, readdirSync(root)]),
);
const marker = join(roots.VIZE_CANON_CACHE_ROOT, "same-binary-state.json");
const previous = existsSync(marker) ? readFileSync(marker, "utf8") : null;
writeFileSync(marker, "cached");
process.stdout.write(JSON.stringify({ roots, before, previous, home: process.env.HOME }) + "\n");
