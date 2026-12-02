import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256 } from "./lsp-cases.ts";
import { array, object, parse } from "./lsp-session.ts";
export function verifyCurrentRuleOracle(
  driver: string,
  baseRoot: string,
  headRoot: string,
  evidence: string,
): void {
  const proofBytes = readFileSync(
    join(driver, ".qualification/oracles/current-rule-help-proof.json"),
  );
  const proof = object(parse(proofBytes.toString("utf8")));
  assert.equal(proof.schemaVersion, 1);
  assert.equal(proof.base, "609a688ae09c01a52a3c2ffa22c2acef742691d1");
  assert.equal(proof.head, "53fe2d1a1e162b052eea92aa76de672c4c178507");
  const owners = array(proof.owners);
  assert.deepEqual(
    owners.map((value) => object(value).path),
    [
      "crates/vize_patina/src/rules/script/prefer_use_template_ref.rs",
      "crates/vize_patina/src/rules/script/prefer_use_template_ref/declarations.rs",
      "crates/vize_patina/src/rules/script/prefer_use_template_ref/snapshots/vize_patina__rules__script__prefer_use_template_ref__tests__reports_ref_null_paired_with_a_template_ref.snap",
    ],
  );
  for (const [root, source] of [
    [baseRoot, proof.base],
    [headRoot, proof.head],
  ]) {
    assert.equal(
      execFileSync("git", ["-C", root as string, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      source,
    );
    for (const value of owners) {
      const owner = object(value);
      assert.equal(typeof owner.path, "string");
      const actual = execFileSync("git", [
        "-C",
        root as string,
        "show",
        `HEAD:${owner.path as string}`,
      ]);
      assert.equal(sha256(actual), owner.sha256);
    }
  }
  const stale = readFileSync(join(driver, ".qualification/oracles/lsp-revisions.json"), "utf8");
  const prospective = readFileSync(
    join(driver, ".qualification/oracles/lsp-revisions-current-609.json"),
    "utf8",
  );
  assert.equal(Buffer.byteLength(stale), 217533);
  assert.equal(sha256(stale), "7040388ec2588e08003949d9c95ce3ed011783f6f8da5e7e9e361f5b75da1314");
  assert.equal(
    sha256(prospective),
    "765f57a536fe4311d1f3540b61400aa01501801896ce2c60b3017b361722a78c",
  );
  const before = "Help: Replace with: const boxRef = useTemplateRef('boxRef')";
  const after = "Help: Replace with: const boxRef = useTemplateRef<HTMLElement>('boxRef')";
  const delta = object(proof.onlyDelta);
  assert.deepEqual([delta.before, delta.after, delta.occurrences], [before, after, 48]);
  assert.equal(stale.split(before).length - 1, 48);
  assert.equal(
    prospective,
    stale.replaceAll(before, after),
    "only48 exact source-proven help substrings may change;all positions/sources/envelopes remain frozen",
  );
  writeFileSync(
    join(evidence, "current-rule-oracle-proof.json"),
    JSON.stringify({ verified: true, proofSha256: sha256(proofBytes), ...proof }, null, 2) + "\n",
  );
}
