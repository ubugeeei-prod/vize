import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { driver, executionAdmission, hash, loadPlan, type Plan } from "./plan.ts";
import {
  assertionWitness,
  controlsPassed,
  nodeOutcome,
  rustOutcome,
  selectSdk,
} from "./inventory.ts";

test("source-only closed35/43 and separateSDK7 plan refuses execution before any payload", () => {
  loadPlan();
  const p = JSON.parse(fs.readFileSync(path.join(driver, "prepared-plan.json"), "utf8")) as Plan;
  assert.equal(p.reviewed, false);
  assert.equal(p.executionAllowed, false);
  assert.equal(p.sdkSeparatePlan.reviewed, false);
  assert.equal(p.sdkSeparatePlan.executionAllowed, false);
  assert.equal(p.cohorts.flatMap((c) => c.owners).length, 35);
  assert.equal(p.cohorts.flatMap((c) => c.outputs).length, 43);
  assert.throws(() => executionAdmission(p), /SOURCE_ONLY_REFUSE_EXECUTION/);
});
test("all four entry modes refuse the false plan without launching the capture kernel", () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "callable43-refusal-"));
  try {
    const fixture = path.join(temporary, "driver");
    fs.cpSync(driver, path.join(fixture, "canon-callable43"), { recursive: true });
    fs.cpSync(
      path.join(driver, "../canon-fixed-native"),
      path.join(fixture, "canon-fixed-native"),
      { recursive: true },
    );
    const prepared = fs.readFileSync(path.join(driver, "prepared-plan.json"));
    fs.writeFileSync(path.join(fixture, "canon-callable43/plan.json"), prepared);
    const bindingFile = path.join(fixture, "canon-callable43/binding.json");
    const binding = JSON.parse(fs.readFileSync(bindingFile, "utf8"));
    binding.planSha256 = hash(prepared);
    fs.writeFileSync(bindingFile, JSON.stringify(binding));
    for (const mode of ["donor", "preflight", "run", "finalize"]) {
      const temp = path.join(temporary, mode);
      fs.mkdirSync(temp);
      const first = Date.now();
      const result = spawnSync(
        process.execPath,
        [path.join(fixture, "canon-callable43/run.ts"), mode],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            RUNNER_TEMP: temp,
            VIZE_CALLABLE43_LANE: "main43",
            VIZE_FIXED_NATIVE_FIRST_STEP_MS: String(first),
            VIZE_FIXED_NATIVE_DEADLINE_MS: String(first + 17 * 60000),
          },
        },
      );
      assert.equal(result.status, 1, result.stderr);
      const out = path.join(temp, "canon-callable43-evidence/main43");
      assert(
        !fs.readdirSync(out).some((file) => file.endsWith(".argv0")),
        "refusal must not launch even final custody",
      );
      const receipt = JSON.parse(fs.readFileSync(path.join(out, `driver-${mode}.json`), "utf8"));
      assert.match(receipt.failure, /SOURCE_ONLY_REFUSE_EXECUTION/);
      assert.deepEqual(receipt.outcomes, []);
    }
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
test("completed assertion failures remain FAIL; skipped, cancelled and infrastructural exits refuse", () => {
  const passed = "test exact::owner ... ok\ntest result: ok. 1 passed; 0 failed; 0 ignored;\n";
  const failed =
    "test exact::owner ... FAILED\ntest result: FAILED. 0 passed; 1 failed; 0 ignored;\n";
  assert.equal(rustOutcome(passed, "exact::owner", 0), "PASS");
  assert.equal(rustOutcome(failed, "exact::owner", 101), "FAIL");
  assert.equal(
    rustOutcome(failed.replace(" ... FAILED", " ... owner output\nFAILED"), "exact::owner", 101),
    "FAIL",
  );
  for (const code of [null, 1, 124, 137])
    assert.throws(() => rustOutcome(failed, "exact::owner", code));
  assert.throws(() => rustOutcome(failed.replace("0 ignored", "1 ignored"), "exact::owner", 101));
  assert.throws(() => rustOutcome(failed, "foreign::owner", 101));
  assert(assertionWitness("", "snapshot assertion for 'a' failed", false));
  assert(assertionWitness("", "assertion `left == right` failed", false));
  assert(!assertionWitness(failed, "unable to launch provider: No such file", false));
  const tap =
    "not ok 1 - vize check does not crash and snapshot matches\n  failureType: 'testCodeFailure'\n  code: 'ERR_ASSERTION'\n# cancelled 0\n# skipped 0\n# todo 0\n";
  assert.equal(nodeOutcome(tap, 1), "FAIL");
  assert(assertionWitness(tap, "", true));
  assert.throws(() => nodeOutcome(tap.replace("# cancelled 0", "# cancelled 1"), 1));
  assert.throws(() => nodeOutcome(tap.replace("snapshot matches", "snapshot matches # SKIP"), 1));
  assert.throws(() => nodeOutcome(tap, 124));
  assert(!assertionWitness(tap.replace("ERR_ASSERTION", "ENOENT"), "", true));
});
test("preflight summary requires all controls and zero skips across Node reporters", () => {
  const raw =
    "✔ required Linux control\nℹ tests 25\nℹ pass 25\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\n";
  controlsPassed(raw, 25, ["required Linux control"]);
  controlsPassed(raw.replaceAll("ℹ ", "# "), 25, ["required Linux control"]);
  assert.throws(() => controlsPassed(raw.replace("skipped 0", "skipped 4"), 25, []));
  assert.throws(() => controlsPassed(raw.replace("tests 25", "tests 21"), 25, []));
  assert.throws(() => controlsPassed(raw, 25, ["missing Linux control"]));
});
test("SDK Cargo metadata requires genuine local normal-ci target and rejects contradictory artifacts", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "callable43-sdk-metadata-")));
  try {
    const packageRoot = path.join(root, "crates/vize_canon"),
      source = "tests/empty_vue_star_exports/main.rs";
    fs.mkdirSync(path.dirname(path.join(packageRoot, source)), { recursive: true });
    fs.writeFileSync(path.join(packageRoot, "Cargo.toml"), "[package]\nname='vize_canon'\n");
    fs.writeFileSync(path.join(packageRoot, source), "// source-only fixture; never compiled\n");
    const binary = path.join(root, "target/ci/deps/empty_vue_star_exports-a123");
    fs.mkdirSync(path.dirname(binary), { recursive: true });
    fs.writeFileSync(binary, "not executed\n");
    fs.chmodSync(binary, 0o755);
    const spec = {
      id: "sdk7",
      package: "vize_canon",
      target: "empty_vue_star_exports",
      kind: "test",
      test: true,
      source,
    };
    const artifact = {
      reason: "compiler-artifact",
      package_id: "path+" + pathToFileURL(packageRoot).href + "#vize_canon@0.0.0",
      manifest_path: path.join(packageRoot, "Cargo.toml"),
      target: { name: spec.target, kind: ["test"], src_path: path.join(packageRoot, source) },
      profile: { test: true },
      executable: binary,
    };
    assert.equal(selectSdk(JSON.stringify(artifact) + "\n", root, spec).binary, binary);
    const refuse = (edit: (copy: typeof artifact) => void) => {
      const copy = structuredClone(artifact);
      edit(copy);
      assert.throws(() => selectSdk(JSON.stringify(copy), root, spec));
    };
    refuse((a) => {
      a.profile.test = false;
    });
    refuse((a) => {
      a.target.kind = ["lib"];
    });
    refuse((a) => {
      a.package_id = "registry+https://example.invalid#vize_canon@0.0.0";
    });
    refuse((a) => {
      a.target.src_path = path.join(packageRoot, "Cargo.toml");
    });
    refuse((a) => {
      a.executable = "/bin/sh";
    });
    const contradictory = { ...artifact, fresh: false };
    assert.throws(() =>
      selectSdk(JSON.stringify(artifact) + "\n" + JSON.stringify(contradictory), root, spec),
    );
    assert.throws(() =>
      selectSdk("unknown nonblank producer text\n" + JSON.stringify(artifact), root, spec),
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
