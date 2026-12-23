import assert from "node:assert/strict";

import { canonical, identity, jsonBytes } from "./lint-preset-source-successors.ts";
import { inverseRestrictedTailwindClasses } from "./lint-preset-restricted-tailwind-classes.ts";
import { inverseScopeVariableModel } from "./lint-preset-scope-variable-model.ts";

const membershipPath =
  "crates/vize_patina/src/preset/snapshots/vize_patina__preset__tests__lint_preset_rule_membership.snap";

// The Tailwind CSS rules are opt-in: no preset enables them, so only the
// opt-in list changes.
const rules = [
  "ecosystem/tailwind-no-unnecessary-whitespace",
  "ecosystem/tailwind-no-duplicate-classes",
  "ecosystem/tailwind-no-unknown-classes",
  "ecosystem/tailwind-no-conflicting-classes",
  "ecosystem/tailwind-no-deprecated-classes",
  "ecosystem/tailwind-enforce-canonical-classes",
  "ecosystem/tailwind-enforce-consistent-class-order",
  "ecosystem/tailwind-enforce-consistent-line-wrapping",
] as const;

// Remove only those opt-in entries before the older ledgers replay.
// Whole-file identities keep any later edit fatal until it receives its own
// finite successor.
export function inverseTailwindClassRules(name: string, body: Buffer): Buffer {
  if (name !== membershipPath) return body;
  body = inverseRestrictedTailwindClasses(name, inverseScopeVariableModel(name, body));
  identity(body, {
    bytes: 40797,
    sha256: "33f59b25895f2fef1e91f6db2a57c781cf021c1243e40d65113d5bcf1db02cd0",
  });
  const text = body.toString();
  const at = text.indexOf("{");
  const table = canonical(Buffer.from(text.slice(at)));
  for (const [preset, entries] of Object.entries(table)) {
    if (!Array.isArray(entries)) continue;
    for (const rule of rules) {
      const count: number = entries.filter((entry: unknown) => entry === rule).length;
      assert.equal(count, preset === "opt_in" ? 1 : 0, `${preset} ${rule}`);
      if (count === 1) entries.splice(entries.indexOf(rule), 1);
    }
  }
  const predecessor = Buffer.concat([Buffer.from(text.slice(0, at)), jsonBytes(table)]);
  identity(predecessor, {
    bytes: 40388,
    sha256: "84bc6a8ea779d92098fa7bfa89e3f1f7eda7c868834b544a95fb6eb6559665e0",
  });
  return predecessor;
}
