import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const base = readFileSync("base-executable.txt", "utf8").trim();
const head = readFileSync("head-executable.txt", "utf8").trim();
const hash = (binary: string): string =>
  createHash("sha256").update(readFileSync(binary)).digest("hex");
const identities = new Map([
  [base, hash(base)],
  [head, hash(head)],
]);
const laws: Array<[string, string, string[]]> = [
  [
    "script-functional",
    "ide::code_action::script_lint",
    [
      "supported_clients_get_versioned_crlf_script_suppression_edits",
      "clients_without_document_change_support_keep_the_existing_edit_shape",
      "stale_versions_closed_and_reopened_snapshots_refuse_script_suppressions",
      "real_script_rule_actions_keep_the_requested_document_version",
    ],
  ],
  [
    "shared-authority",
    "ide::code_action::versioned_lint_edits::tests",
    [
      "checked_original_spans_emit_whole_versioned_utf16_edits_without_changing_source",
      "stale_versions_reopened_documents_and_missing_documents_refuse_before_publication",
    ],
  ],
];
for (const [label, pattern, required] of laws) {
  const run = spawnSync(head, [pattern, "--nocapture", "--test-threads=1"], {
    encoding: "utf8",
    timeout: 120_000,
  });
  const text = `${run.stdout ?? ""}${run.stderr ?? ""}`;
  writeFileSync(`evidence/${label}.log`, text);
  assert.equal(run.status, 0, text);
  assert.match(text, /test result: ok\. [1-9][0-9]* passed/);
  for (const name of required) assert.ok(text.includes(`${name} ... ok`), text);
}
type Phase = "base" | "head" | "control-a" | "control-b";
interface Row {
  mode: string;
  pair: number;
  phase: Phase;
  scenario: string;
  calls: number;
  totalNs: number;
  nsPerOperation: number;
}
const raw: Row[] = [];
for (const mode of ["combined", "helper-only"])
  for (let pair = 0; pair < 21; pair++) {
    const order: Array<[Phase, string]> =
      pair % 2 === 0
        ? [
            ["base", base],
            ["head", head],
          ]
        : [
            ["head", head],
            ["base", base],
          ];
    order.push(["control-a", base], ["control-b", base]);
    for (const [phase, binary] of order) {
      const env = { ...process.env };
      delete env.VIZE_HELPER_ONLY;
      if (mode === "helper-only") env.VIZE_HELPER_ONLY = "1";
      const run = spawnSync(
        binary,
        ["script_suppression_action_batch", "--ignored", "--nocapture", "--test-threads=1"],
        { env, encoding: "utf8", timeout: 120_000 },
      );
      const text = `${run.stdout ?? ""}${run.stderr ?? ""}`;
      writeFileSync(`evidence/${mode}-pair-${pair.toString().padStart(2, "0")}-${phase}.log`, text);
      assert.equal(run.status, 0, text);
      assert.match(text, /test result: ok\. 1 passed/);
      const actions = [...text.matchAll(/ACTION_BATCH scenario=(\S+) calls=(\d+) total_ns=(\d+)/g)];
      assert.equal(actions.length, mode === "combined" ? 4 : 0, text);
      const helpers = [
        ...text.matchAll(
          /EDIT_BATCH size=(\S+) body=(\S+) edits=(\d+) calls=(\d+) total_ns=(\d+)/g,
        ),
      ];
      assert.equal(helpers.length, 24, text);
      for (const match of actions) {
        const calls = Number(match[2]),
          totalNs = Number(match[3]);
        raw.push({
          mode,
          pair,
          phase,
          scenario: match[1],
          calls,
          totalNs,
          nsPerOperation: totalNs / calls,
        });
      }
      for (const match of helpers) {
        const calls = Number(match[4]),
          totalNs = Number(match[5]);
        raw.push({
          mode,
          pair,
          phase,
          scenario: `helper-${match[1]}-${match[2]}-${match[3]}`,
          calls,
          totalNs,
          nsPerOperation: totalNs / calls,
        });
      }
      writeFileSync("evidence/raw.json", JSON.stringify(raw, null, 2) + "\n");
    }
  }
const median = (values: number[]): number =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
const summary: object[] = [];
for (const mode of ["combined", "helper-only"])
  for (const scenario of [
    ...new Set(raw.filter((r) => r.mode === mode).map((r) => r.scenario)),
  ].sort()) {
    const pairs = Array.from({ length: 21 }, (_, pair) => {
      const values = new Map(
        raw
          .filter((r) => r.mode === mode && r.scenario === scenario && r.pair === pair)
          .map((r) => [r.phase, r.nsPerOperation]),
      );
      const value = (phase: Phase): number => {
        const found = values.get(phase);
        assert.ok(found !== undefined);
        return found;
      };
      return {
        pair,
        base: value("base"),
        head: value("head"),
        headOverBase: value("head") / value("base"),
        controlOverControl: value("control-b") / value("control-a"),
      };
    });
    const row = {
      mode,
      scenario,
      baseMedianNs: median(pairs.map((p) => p.base)),
      headMedianNs: median(pairs.map((p) => p.head)),
      medianRatio: median(pairs.map((p) => p.headOverBase)),
      controlMedianRatio: median(pairs.map((p) => p.controlOverControl)),
      pairs,
    };
    summary.push(row);
    console.log(JSON.stringify({ ...row, pairs: undefined }));
  }
writeFileSync("evidence/summary.json", JSON.stringify(summary, null, 2) + "\n");
for (const [binary, identity] of identities) assert.equal(hash(binary), identity);
