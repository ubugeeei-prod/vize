// Repository locations and the shared rule vocabulary of the rule-parity
// matrix generator's stages. Keeping the artifact paths in one place keeps the
// regeneration command quoted in the artifact header in sync with the command
// the CLI actually accepts.

import path from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "..",
);
export const PATINA_SRC = path.join(repoRoot, "linter", "core", "src");
/** The traits a rule implements and the shapes it reports. */
export const RULE_API_SRC = path.join(repoRoot, "linter", "rule", "src");
export const RULES_DIR = path.join(repoRoot, "linter", "builtin_rules", "src");
export const ARTIFACT_REL = "artifacts/davinci-ledgers/rule-parity.md";
export const ARTIFACT = path.join(repoRoot, ARTIFACT_REL);
export const OVERRIDES_REL = "docs/next/plan/rule-parity-overrides.toml";
export const OVERRIDES = path.join(repoRoot, OVERRIDES_REL);
export const REGEN_COMMAND = "node .x/support/compat/next/rule-parity.ts --write";

/** `static META` type -> rule family, the partition every count is grouped by. */
export const META_KINDS = new Map<string, string>([
  ["RuleMeta", "template-family"],
  ["ScriptRuleMeta", "script"],
  ["CssRuleMeta", "css"],
  ["MuseaRuleMeta", "musea"],
]);
export const RULE_TRAITS = ["Rule", "MarkupRule", "ScriptRule", "CssRule", "MuseaRule"];
export const CLASSIFICATIONS = ["neutral-core-candidate", "vue-dialect-bound", "container-bound"];
