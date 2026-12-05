// Probe actual Node resolution; semantics stay in the unchanged source oracle.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { hash, physical, save } from "./protocol.ts";

const [rootArgument, ownerArgument, output] = process.argv.slice(2);
assert(rootArgument && ownerArgument && output);
const root = fs.realpathSync(rootArgument),
  require = createRequire(ownerArgument);
const expected: Record<string, string> = {
  sass: "1.108.1",
  "@vue/compiler-sfc": "3.5.35",
  "@jridgewell/sourcemap-codec": "1.6.0",
  "postcss-selector-parser": "7.1.6",
  vue: "3.5.35",
};
const rows = Object.entries(expected).map(([name, version]) => {
  const entry = fs.realpathSync(require.resolve(name));
  assert(entry.startsWith(root + path.sep));
  let folder = path.dirname(entry),
    manifest = "";
  for (;;) {
    const candidate = path.join(folder, "package.json");
    if (fs.existsSync(candidate) && JSON.parse(physical(candidate).toString()).name === name) {
      manifest = candidate;
      break;
    }
    const parent = path.dirname(folder);
    assert.notEqual(parent, folder);
    folder = parent;
  }
  const metadata = JSON.parse(physical(manifest).toString());
  assert.equal(metadata.version, version);
  return {
    name,
    version,
    manifest,
    manifestSha256: hash(physical(manifest)),
    entry,
    entrySha256: hash(physical(entry)),
  };
});
save(output, rows);
