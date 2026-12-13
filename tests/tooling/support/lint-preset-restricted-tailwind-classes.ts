import assert from "node:assert/strict";
import { identity } from "./lint-preset-source-successors.ts";

const membershipPath =
  "crates/vize_patina/src/preset/snapshots/vize_patina__preset__tests__lint_preset_rule_membership.snap";

/** Restore the complete unchanged eight-rule predecessor before its old inverse. */
export function inverseRestrictedTailwindClasses(name: string, body: Buffer): Buffer {
  if (name !== membershipPath) return body;
  identity(body, {
    bytes: 40845,
    sha256: "007877f839108973ee0bd8a50dd4fb900a687475ab882a17f91513a09991f022",
  });
  const entry = '    "ecosystem/tailwind-no-restricted-classes",\n';
  const text = body.toString();
  assert.equal(text.split(entry).length, 2);
  const before = Buffer.from(text.replace(entry, ""));
  identity(before, {
    bytes: 40797,
    sha256: "33f59b25895f2fef1e91f6db2a57c781cf021c1243e40d65113d5bcf1db02cd0",
  });
  return before;
}
