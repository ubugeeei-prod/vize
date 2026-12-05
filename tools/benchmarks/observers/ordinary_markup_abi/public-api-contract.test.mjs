import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { PIN } from "./state.mjs";
const repo = process.env.GITHUB_WORKSPACE
  ? path.join(process.env.GITHUB_WORKSPACE, "head")
  : fileURLToPath(new URL("../../../../", import.meta.url));
function source(sha, file) {
  const r = spawnSync("git", ["-C", repo, "show", `${sha}:${file}`], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.signal, null);
  assert.ifError(r.error);
  return r.stdout;
}
function validate(query, policy) {
  assert.doesNotMatch(query, /\bLintInput\b/u);
  assert.match(query, /\bLintL2Template::lower\(/u);
  assert.match(query, /\bLintL2Template::lower_in_dom\(/u);
  assert.doesNotMatch(policy, /\brule::/u);
  assert.match(policy, /LintContext, LintResult, Linter, Rule, RuleMeta, RuleRegistry/u);
}
test("both exact frozen sources expose the genuine public owner aliases and observer never imports private names", () => {
  const query = readFileSync(new URL("queries.rs", import.meta.url), "utf8"),
    policy = readFileSync(new URL("policy.rs", import.meta.url), "utf8");
  validate(query, policy);
  for (const pin of [PIN.base, PIN.head]) {
    const lib = source(pin.sha, "crates/vize_patina/src/lib.rs"),
      markup = source(pin.sha, "crates/vize_patina/src/markup.rs"),
      l2 = source(pin.sha, "crates/vize_patina/src/markup/l2.rs");
    assert(lib.includes("pub use rule::{Rule, RuleCategory, RuleHooks, RuleMeta, RuleRegistry};"));
    assert.match(
      markup,
      /pub type LintL2Template<'a> =\s*l2::LintL2Template<'a, std::vec::Vec<vize_l2::provenance::ProvenanceRecord>>;/u,
    );
    assert(markup.includes("pub(crate) type LintInput<'a>"));
    assert(l2.includes("impl<'a, P: ProvenanceSink + Default> LintL2Template<'a, P>"));
    assert(l2.includes("pub fn lower(allocator:"));
    assert(l2.includes("pub fn lower_in_dom(allocator:"));
    assert(l2.includes("pub fn markup(&self) -> L2Markup<'_>"));
  }
  assert.throws(() => validate(query.replaceAll("LintL2Template", "LintInput"), policy));
  assert.throws(() =>
    validate(
      query,
      policy.replace(
        "LintContext, LintResult, Linter, Rule, RuleMeta, RuleRegistry",
        "LintContext, LintResult, Linter, rule::{Rule, RuleMeta, RuleRegistry}",
      ),
    ),
  );
});
