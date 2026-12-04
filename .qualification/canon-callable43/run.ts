import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { driver, executionAdmission, json, save, text } from "./plan.ts";
import { controlsPassed } from "./inventory.ts";
import {
  admit,
  allDrained,
  call,
  cancel,
  corsa,
  env,
  evidence,
  lane,
  metadata,
  mode,
  outcomes,
  p,
  selected,
} from "./controller.ts";
import { assessRetainedObservations, finalize, retainPending } from "./retention.ts";
import { runPayloads } from "./phases.ts";

let failure: string | null = null;
try {
  executionAdmission(p);
  if (lane === "sdk7") {
    const sdk = p.sdkSeparatePlan as typeof p.sdkSeparatePlan & {
      reviewed: boolean;
      executionAllowed: boolean;
    };
    assert(sdk.reviewed === true && sdk.executionAllowed === true, "SDK source-only refusal");
  }
  admit();
  if (mode === "finalize") await finalize();
  else if (mode === "donor") {
    const result = await call("controls-donor", [
      process.execPath,
      "--test",
      path.join(driver, "../canon-fixed-native/capture.test.ts"),
    ]);
    assert(result.passed);
    controlsPassed(text(path.join(evidence, "controls-donor.stdout")), 4, p.controls.donorControls);
    save(path.join(evidence, "donor-controls.json"), {
      passed: 4,
      skipped: 0,
      beforeProductCheckout: true,
    });
  } else if (mode === "preflight") {
    assert.deepEqual(json(path.join(evidence, "donor-controls.json")), {
      passed: 4,
      skipped: 0,
      beforeProductCheckout: true,
    });
    assert(
      await call("admission", [
        process.execPath,
        path.join(driver, "verify.ts"),
        "admission",
        evidence,
      ]).then((r) => r.passed),
    );
    for (const [label, argv, count, names] of [
      [
        "controls-product",
        [process.execPath, ...p.controls.productArgv.slice(1)],
        25,
        p.controls.linuxCollectorControls,
      ],
    ] as const) {
      const result = await call(label, [...argv]);
      assert(result.passed);
      controlsPassed(text(path.join(evidence, `${label}.stdout`)), count, [...names]);
    }
    const prior = retainPending(path.join(evidence, "preexisting-pending"));
    assert.equal(prior.length, 0, "fresh product checkout required before Cargo");
    save(path.join(evidence, "preflight.json"), {
      donorPassed: 4,
      productPassed: 25,
      skipped: 0,
      beforeCargo: true,
      qualified: false,
    });
  } else {
    assert.deepEqual(json(path.join(evidence, "preflight.json")), {
      donorPassed: 4,
      productPassed: 25,
      skipped: 0,
      beforeCargo: true,
      qualified: false,
    });
    assert(
      (
        await call("provider-quarantine", [
          process.execPath,
          path.join(driver, "verify.ts"),
          "quarantine",
          evidence,
        ])
      ).passed,
    );
    for (const [label, argv] of [
      ["rustc", ["rustc", "-Vv"]],
      ["cargo", ["cargo", "-Vv"]],
      ["nextest", ["cargo", "nextest", "--version"]],
      ["corsa", [corsa, "--version"]],
    ] as const)
      assert((await call(label, [...argv])).passed);
    assert(
      (await call("before", [process.execPath, path.join(driver, "verify.ts"), "before", evidence]))
        .passed,
    );
    await runPayloads();
  }
} catch (error) {
  failure = String(error);
  process.exitCode = 1;
} finally {
  if (mode === "run" || mode === "finalize") {
    if (
      allDrained &&
      Object.keys(selected).length &&
      !fs.existsSync(path.join(evidence, "selected.json"))
    )
      save(path.join(evidence, "selected.json"), selected);
    if (
      allDrained &&
      Object.keys(metadata).length &&
      !fs.existsSync(path.join(evidence, "metadata-before.json"))
    )
      save(path.join(evidence, "metadata-before.json"), metadata);
    try {
      await finalize();
    } catch (error) {
      failure ??= String(error);
      process.exitCode = 1;
    }
    if (mode === "run" && lane === "main43")
      try {
        assessRetainedObservations();
      } catch (error) {
        failure ??= String(error);
        process.exitCode = 1;
      }
  }
  const terminal = path.join(evidence, `driver-${mode}.json`);
  if (!fs.existsSync(terminal))
    save(terminal, {
      state: "unqualified",
      lane,
      failure,
      outcomes,
      source: p.productSource,
      globalAborted: cancel.signal.aborted,
      allDrained,
      originalFailuresPreserved: true,
      qualified: false,
      snapshotAccepted: false,
      nativeAdoptionCredit: false,
      performanceCredit: false,
      fullCliApiProgramCredit: false,
    });
}
// The original normal and observer failures remain red even with a complete observation archive.
if (mode === "run" && lane === "main43") process.exitCode = 1;
