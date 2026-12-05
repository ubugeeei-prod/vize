import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { test } from "node:test";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { overlaySource, overlayDestination } from "./custody.mjs";
import "./producer-controls.mjs";
import {
  catalog,
  ARCHES,
  OPERATIONS,
  PAIRS,
  MEMORY_PAIRS,
  FROZEN_OVERLAY,
  corrected,
} from "./catalog.mjs";
import { CONTROL_FILES, controlArguments } from "./control-plan.mjs";
import { PIN } from "./state.mjs";
const fragment = JSON.parse(readFileSync(new URL("job-fragment.json", import.meta.url), "utf8"));
function validate(job) {
  assert.equal(
    job.if,
    "github.event_name == 'workflow_dispatch' && inputs.callback_constructor_profile && !inputs.markup_reuse_profile",
  );
  assert.equal(job["runs-on"], "blacksmith-16vcpu-ubuntu-2404");
  assert.equal(job["timeout-minutes"], 240);
  assert.equal(job.env.CALLBACK_CONSTRUCTOR_PROFILE, "${{ inputs.callback_constructor_profile }}");
  const uploads = job.steps.filter((step) => step.uses?.startsWith("actions/upload-artifact@"));
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].if, "always()");
  assert.equal(uploads[0].with.path, "callback-constructor-evidence/");
  assert.equal(uploads[0].with["include-hidden-files"], true);
  assert.equal(uploads[0].with["retention-days"], 90);
  const head = job.steps.find((step) => step.with?.path === "head");
  assert.equal(head.with["fetch-depth"], 0);
  const runs = job.steps.flatMap((step) => (step.run ? [step.run] : []));
  assert.equal(runs.filter((run) => run.endsWith("callback_constructor/run.mjs")).length, 1);
  assert(runs.some((run) => run.endsWith("callback_constructor/validate.mjs")));
  const controls = readFileSync(new URL("validate.mjs", import.meta.url), "utf8");
  assert(controls.includes("controlArguments(owner)"));
  assert.deepEqual(CONTROL_FILES, [
    "contract.test.mjs",
    "driver.test.mjs",
    "archive-contract.test.mjs",
    "custody-extra.test.mjs",
    "integration-contract.test.mjs",
  ]);
  assert.deepEqual(controlArguments("/fixed/owner"), [
    "--test",
    ...CONTROL_FILES.map((file) => "/fixed/owner/" + file),
  ]);
  assert(
    runs.every(
      (run) =>
        !/[;&|]|--cfg|RUSTFLAGS|CARGO_PROFILE|--runs|--warmups|callgrind|markup_reuse\/run/u.test(
          run,
        ),
    ),
  );
  return job;
}
test("reviewed integration fragment keeps one original24 campaign and explicitly uploads hidden physical source", () => {
  validate(fragment);
  for (const mutate of [
    (job) => (job.steps.at(-1).with["include-hidden-files"] = false),
    (job) => (job.steps.at(-1).with.path = "./"),
    (job) => (job.steps.find((step) => step.with?.path === "head").with["fetch-depth"] = 1),
    (job) =>
      job.steps.push({
        run: "node driver/tools/benchmarks/observers/callback_constructor/run.mjs",
      }),
    (job) => (job.if = "true"),
  ]) {
    const changed = structuredClone(fragment);
    mutate(changed);
    assert.throws(() => validate(changed));
  }
});
test("all5 measured Rust byte pins,24catalog/96strata/31pairs/3warmups/192captures/384heap/576RSS and6n/c rows remain fixed", () => {
  for (const [file, sha] of Object.entries(FROZEN_OVERLAY))
    assert.equal(
      createHash("sha256")
        .update(readFileSync(new URL(`fixtures/original24/${file}`, import.meta.url)))
        .digest("hex"),
      sha,
    );
  const plans = catalog(),
    rows = ARCHES.flatMap((arch) =>
      OPERATIONS.flatMap((operation) => plans.map((plan) => ({ arch, operation, plan }))),
    );
  assert.equal(plans.length, 24);
  assert.equal(rows.length, 96);
  assert.equal(PAIRS, 31);
  assert.equal(MEMORY_PAIRS, 3);
  assert.equal(rows.length * PAIRS, 2976);
  assert.equal(rows.length * 2 * 2, 384);
  assert.equal(rows.length * MEMORY_PAIRS * 2, 576);
  assert.equal(plans.length * 8, 192);
  assert.equal(
    rows.filter((row) => row.operation === "callbacks" && corrected(row.plan)).length,
    6,
  );
  for (const plan of plans) {
    assert.equal(plan.case.warmups, 3);
    assert.equal(plan.case.construct_iterations, plan.entries > 10000 ? 16 : 512);
    assert.equal(plan.case.callback_iterations, plan.entries > 10000 ? 2 : 64);
  }
  assert.deepEqual(PIN.smallvec.features, {
    base: ["serde", "union"],
    head: ["const_generics", "serde", "union"],
  });
});
test("new body authority is active before captures with full final checks and no historical weaker route", () => {
  const run = readFileSync(new URL("run.mjs", import.meta.url), "utf8"),
    archive = readFileSync(new URL("archive.mjs", import.meta.url), "utf8"),
    smallvec = readFileSync(new URL("smallvec.mjs", import.meta.url), "utf8");
  assert(
    run.indexOf("prepareSmallvecArchive(") <
      run.indexOf("for(const role of ROLES)for(const arch of ARCHES)for(const mode of MODES)"),
  );
  assert(run.includes("smallvecSourceCustody(variant,evidence,!capturedSmallvecRoles.has(role))"));
  assert(run.includes("smallvecSourceCustody(variant,evidence,false)"));
  assert(run.includes("guardJournal(evidence,manifest.command_count)"));
  assert(run.includes("current.all_rust_cargo,source.all_rust_cargo"));
  assert.match(smallvec, /assert\.equal\(\s*dependency\.files\.length,\s*11\s*\)/u);
  assert(archive.includes("locked transport bytes before decompression"));
  assert(!run.includes("reuse-elf"));
});

test("named validation provider has one frozen5-file runtime argv with no environment/CLI override", () => {
  assert(Object.isFrozen(CONTROL_FILES));
  assert.throws(() => CONTROL_FILES.pop());
  const args = controlArguments("/fixture/owner");
  assert(Object.isFrozen(args));
  assert.equal(args.length, 6);
  assert.equal(new Set(args).size, 6);
  assert.throws(() => controlArguments("relative-owner"));
  const provider = readFileSync(new URL("validate.mjs", import.meta.url), "utf8");
  assert.match(
    provider,
    /run\([\s\S]*?"node-controls",[\s\S]*?process\.execPath,[\s\S]*?controlArguments\(owner\)/u,
  );
  assert.doesNotMatch(provider, /process\.argv|process\.env\.(?:CONTROL|TEST)_/u);
});

test("literal historical Rust fixtures keep every old byte pin and compiled overlay destination", () => {
  const owner = path.dirname(fileURLToPath(import.meta.url));
  for (const name of Object.keys(FROZEN_OVERLAY)) {
    assert.equal(overlaySource(owner, name), path.join(owner, "fixtures/original24", name));
    assert(
      !existsSync(path.join(owner, name)),
      "historical Rust body must only live under fixtures",
    );
    assert.equal(
      overlayDestination(name),
      name === "main.rs"
        ? "crates/vize_patina/examples/callback_constructor_observer.rs"
        : `crates/vize_patina/examples/${name}`,
    );
  }
  assert.throws(() => overlaySource(owner, "../foreign.rs"));
});
