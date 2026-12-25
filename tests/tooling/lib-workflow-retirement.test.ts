import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { workflowPredecessor } from "../../.x/support/ci/workflow-program-history.ts";

const root = new URL("../../", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root));
const current = read(".github/workflows/06-native-smoke.yml");
const restore = (bytes: Buffer) => workflowPredecessor("06-native-smoke", bytes, read);

test("retirement preserves the authenticated complete native-smoke history", () => {
  const historical = restore(current).toString();
  assert.ok(historical.includes(" npm/marquette "));
  assert.ok(!current.toString().includes(" npm/marquette "));
});

test("retirement cannot admit another package removal or an unrelated workflow edit", () => {
  for (const [from, to] of [
    [" cli/npm/vize ", " "],
    [" linter/plugin-sdk ", " linter/plugin-sdk linter/plugin-sdk "],
    ["timeout-minutes: 30", "timeout-minutes: 31"],
  ]) {
    assert.ok(current.toString().includes(from));
    assert.throws(() => restore(Buffer.from(current.toString().replace(from, to))));
  }
  assert.throws(() => restore(Buffer.concat([current, Buffer.from("# unreviewed\n")])));
});
