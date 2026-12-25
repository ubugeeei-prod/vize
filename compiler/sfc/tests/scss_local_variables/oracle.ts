// Version-gate the unchanged whole CSS/map oracle; no compiler evaluator is copied here.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const sass = require("sass") as { info: string };
const entry = fs.realpathSync(require.resolve("sass"));
let manifest = path.join(path.dirname(entry), "package.json");
for (;;) {
  if (fs.existsSync(manifest)) {
    const metadata = JSON.parse(fs.readFileSync(manifest, "utf8"));
    if (metadata.name === "sass") break;
  }
  const parent = path.dirname(path.dirname(manifest));
  assert.notEqual(parent, path.dirname(manifest), "physical Sass package owner not found");
  manifest = path.join(parent, "package.json");
}
const bytes = fs.readFileSync(manifest);
assert.equal(JSON.parse(bytes.toString("utf8")).version, "1.108.1");
process.stderr.write(
  "SCSS_LOCAL_REFERENCE=" +
    JSON.stringify({
      manifest,
      manifestSha256: createHash("sha256").update(bytes).digest("hex"),
      entry,
      entrySha256: createHash("sha256").update(fs.readFileSync(entry)).digest("hex"),
      version: "1.108.1",
      info: sass.info,
    }) +
    "\n",
);
await import("../component_scss/oracle.ts");
