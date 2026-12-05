import assert from "node:assert/strict";
import path from "node:path";
export const CONTROL_FILES = Object.freeze([
  "contract.test.mjs",
  "driver.test.mjs",
  "archive-contract.test.mjs",
  "custody-extra.test.mjs",
  "integration-contract.test.mjs",
]);
export function controlArguments(owner) {
  assert(path.isAbsolute(owner) && path.normalize(owner) === owner);
  return Object.freeze(["--test", ...CONTROL_FILES.map((file) => path.join(owner, file))]);
}
