import assert from "node:assert/strict";
import { test } from "node:test";

import {
  checkedPackagesBeforeNativeBuild,
  checkedPackagesViaVpRun,
} from "../../.x/config/vite-plus/task-inputs.ts";

test("native-dependent UI checks run after native CI build", () => {
  assert.equal(checkedPackagesViaVpRun.includes("./ui/core"), true);
  assert.equal(checkedPackagesBeforeNativeBuild.includes("./ui/core"), false);
});
