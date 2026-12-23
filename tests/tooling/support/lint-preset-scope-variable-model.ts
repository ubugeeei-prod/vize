import assert from "node:assert/strict";
import { identity } from "./lint-preset-source-successors.ts";

const membershipPath =
  "crates/vize_patina/src/preset/snapshots/vize_patina__preset__tests__lint_preset_rule_membership.snap";

/** Remove the opt-in `vue/no-v-model-on-scope-variable` entry before the older inverses. */
export function inverseScopeVariableModel(name: string, body: Buffer): Buffer {
  if (name !== membershipPath) return body;
  identity(body, {
    bytes: 40885,
    sha256: "aa552c30dc43963713f5437546955a954fdd5c669f3a42f57f794dd708ca9aea",
  });
  const entry = '    "vue/no-v-model-on-scope-variable",\n';
  const text = body.toString();
  assert.equal(text.split(entry).length, 2);
  const before = Buffer.from(text.replace(entry, ""));
  identity(before, {
    bytes: 40845,
    sha256: "007877f839108973ee0bd8a50dd4fb900a687475ab882a17f91513a09991f022",
  });
  return before;
}
