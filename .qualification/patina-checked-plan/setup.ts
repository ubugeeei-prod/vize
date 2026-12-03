import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

assert.equal(process.version, "v24.14.0");
const temp = process.env.RUNNER_TEMP;
assert(temp && path.isAbsolute(temp));
const driver = path.dirname(fileURLToPath(import.meta.url));
const evidence = path.join(temp, "patina-checked-plan-evidence/driver");
fs.mkdirSync(evidence, { recursive: true });
for (const name of fs.readdirSync(driver))
  if (/\.(?:ts|json|pkl|md)$/.test(name))
    fs.copyFileSync(path.join(driver, name), path.join(evidence, name));
