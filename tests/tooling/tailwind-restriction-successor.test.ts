import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { inverseRestrictedTailwindClasses } from "./support/lint-preset-restricted-tailwind-classes.ts";
const name =
  "crates/vize_patina/src/preset/snapshots/vize_patina__preset__tests__lint_preset_rule_membership.snap";
const root = new URL("../../", import.meta.url);
const after = fs.readFileSync(new URL(name, root));
const entry = '    "ecosystem/tailwind-no-restricted-classes",\n';
test("only the complete opt-in addition restores the unchanged Tailwind predecessor", () => {
  const before = inverseRestrictedTailwindClasses(name, after);
  assert.equal(before.toString(), after.toString().replace(entry, ""));
  for (const wrong of [
    before,
    Buffer.from(after.toString().replace(entry, entry + entry)),
    Buffer.concat([after, Buffer.from("\n")]),
    Buffer.from(after.toString().replace("essential", "unrelated")),
  ])
    assert.throws(() => inverseRestrictedTailwindClasses(name, wrong));
  assert.equal(inverseRestrictedTailwindClasses("unrelated", after), after);
});
