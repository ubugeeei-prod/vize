import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SPEC } from "./design.ts";
import { assertAuthority, loadPlan, measure, preflight } from "./execution.ts";
import { sha256 } from "./invariants.ts";
import type { Cohort } from "./model.ts";
import { prepare } from "./prepare.ts";
import { analyze } from "./statistics.ts";
import { validateSequence } from "./packets.ts";
import { verifyPreflight } from "./preflight.ts";
import { inventory } from "./artifacts.ts";

const [phase, ...args] = process.argv.slice(2);
function option(name: string): string {
  const index = args.indexOf(name);
  assert.ok(
    index >= 0 && args[index + 1] && !args[index + 1]!.startsWith("--"),
    `${name} is required`,
  );
  return path.resolve(args[index + 1]!);
}
function exactOptions(names: readonly string[]): void {
  assert.equal(args.length, names.length * 2);
  assert.deepEqual(args.filter((_, index) => index % 2 === 0).sort(), [...names].sort());
}
try {
  if (phase === "inventory") {
    exactOptions(["--out"]);
    inventory(option("--out"));
  } else if (phase === "prepare") {
    exactOptions(["--base", "--head", "--out"]);
    await prepare(option("--base"), option("--head"), option("--out"));
  } else {
    assert.ok(
      phase === "preflight" || phase === "measure" || phase === "analyze",
      "unknown phase has no execution capability",
    );
    exactOptions(["--plan"]);
    const filename = option("--plan");
    const plan = loadPlan(filename);
    if (phase === "preflight") await preflight(plan);
    else if (phase === "measure") await measure(plan);
    else {
      const output = path.join(plan.out, "analysis.json");
      try {
        assertAuthority(plan);
        const cohort = JSON.parse(
          readFileSync(path.join(plan.out, "cohort.json"), "utf8"),
        ) as Cohort;
        assert.equal(cohort.schema, "vize.oxlint.balanced-resource-cohort.v1");
        assert.equal(cohort.designSha256, plan.designSha256);
        assert.equal(cohort.planSha256, sha256(readFileSync(filename)));
        assert.equal(cohort.completed, true, "an incomplete cohort remains HOLD");
        assert.equal(cohort.failure, null);
        assert.equal(cohort.records.length, 264);
        const before = verifyPreflight(plan);
        assert.equal(
          cohort.preflightSha256,
          sha256(readFileSync(path.join(plan.out, "preflight.json"))),
        );
        for (const record of cohort.records) {
          assert.deepEqual(
            JSON.parse(
              readFileSync(path.join(plan.out, "processes", `${record.id}.json`), "utf8"),
            ) as unknown,
            record,
          );
          assert.equal(
            record.nativeRaw,
            readFileSync(path.join(plan.out, "processes", `${record.id}-native.jsonl`), "utf8"),
          );
        }
        const result = analyze(validateSequence(plan, cohort.records, before.report));
        writeFileSync(
          output,
          JSON.stringify(
            {
              ...result,
              planSha256: cohort.planSha256,
              designSha256: plan.designSha256,
              driverSha: plan.driverSha,
              nativeSource: SPEC.native.source,
              comparisonScope: SPEC.comparisonScope,
              maximumRssScope: SPEC.maximumRssScope,
              nativeBeforeAfterCredit: false,
              machine: plan.machine,
              workflow: plan.workflow,
            },
            null,
            2,
          ) + "\n",
        );
        console.log(
          JSON.stringify({ gate: result.gate, holds: result.holds, sourceReleaseCredit: false }),
        );
        if (result.gate === "HOLD") process.exitCode = 2;
      } catch (failure) {
        writeFileSync(
          output,
          JSON.stringify(
            { gate: "HOLD", error: String(failure), sourceReleaseCredit: false },
            null,
            2,
          ) + "\n",
        );
        throw failure;
      }
    }
  }
} catch (failure) {
  console.error(String(failure));
  process.exitCode = 1;
}
