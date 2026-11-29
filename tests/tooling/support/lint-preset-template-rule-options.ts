import assert from "node:assert/strict";

import { identity } from "./lint-preset-source-successors.ts";

const happyPathPath = "crates/vize_patina/src/rule/happy_path.rs";

// vue/no-lone-template gained a configurable `ignoreAccessible` field, so the
// happy-path registration constructs its default value. The preset and its
// membership are unchanged.
const registration = [
  `        registry.register(Box::new(crate::rules::vue::NoLoneTemplate::default()));
`,
  `        registry.register(Box::new(crate::rules::vue::NoLoneTemplate));
`,
] as const;

// Restore only that exact constructor before the older ledgers replay.
// Whole-file identities keep any later edit fatal until it receives its own
// finite successor.
export function inverseTemplateRuleOptions(name: string, body: Buffer): Buffer {
  if (name !== happyPathPath) return body;
  identity(body, {
    bytes: 9067,
    sha256: "c344785c4c146c1f6c3641673eeace9bfe319a00243e1c858249489eb960bf67",
  });
  const text = body.toString();
  const [after, before] = registration;
  assert.equal(text.split(after).length, 2, name);
  const predecessor = Buffer.from(text.replace(after, before));
  identity(predecessor, {
    bytes: 9056,
    sha256: "9a34d1db072900b0f63f9900a5e56fd446edf367b7a2c06390c1a2bda0228287",
  });
  return predecessor;
}
