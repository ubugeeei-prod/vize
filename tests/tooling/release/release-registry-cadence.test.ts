import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cadenceRegistryDecision,
  incompletePriorReleaseTargets,
  laggingPriorReleaseCrates,
  nextStampVersion,
  priorReleaseCompleteness,
} from "../../../tools/support/release/release/main.ts";

test("a new release requires the prior tag on npm", () => {
  assert.deepEqual(incompletePriorReleaseTargets("0.510.0", ["0.510.0"]), []);
  assert.deepEqual(incompletePriorReleaseTargets("0.510.0", ["0.509.0"]), ["npm:vize@0.510.0"]);
});

test("the next stamp is known while the prior tag is still reaching npm", () => {
  // v0.799.0 is tagged and not yet on npm: a cut refuses, a cache warmer still stamps.
  const tags = ["v0.798.0", "v0.799.0"];
  const npmPublished = ["0.797.0", "0.798.0"];
  assert.deepEqual(incompletePriorReleaseTargets("0.799.0", npmPublished), ["npm:vize@0.799.0"]);
  assert.equal(nextStampVersion("0.798.0", tags, npmPublished), "0.800.0");
  // The stamp is the same once that release completes, so the warm disk stays valid.
  assert.equal(nextStampVersion("0.798.0", tags, [...npmPublished, "0.799.0"]), "0.800.0");
  assert.equal(nextStampVersion("not-a-version", [], []), null);
});

test("crates.io gaps of the prior tag are reported for every published crate", async () => {
  let calls = 0;
  const lagging = await laggingPriorReleaseCrates("0.510.0", async (crate) => {
    calls += 1;
    if (crate === "vize_oxc_parser") return { kind: "missing" };
    if (crate === "vize_patina") return { kind: "query-failed", message: "HTTP 429" };
    return { kind: "published" };
  });
  assert.equal(calls, 32);
  assert.deepEqual(lagging, ["crates:vize_oxc_parser@0.510.0", "crates:vize_patina@0.510.0"]);
});

test("cadence waits for npm but not for a stalled crates.io index", async () => {
  const stalledIndex = await priorReleaseCompleteness(
    ["v0.509.0", "v0.510.0"],
    ["0.510.0"],
    async (crate) => (crate === "vize_patina" ? { kind: "missing" } : { kind: "published" }),
  );
  assert.deepEqual(stalledIndex.lagging, ["crates:vize_patina@0.510.0"]);
  assert.equal(cadenceRegistryDecision(stalledIndex), null);

  const incomplete = await priorReleaseCompleteness(
    ["v0.509.0", "v0.510.0"],
    ["0.509.0"],
    async () => ({ kind: "published" }),
  );
  assert.deepEqual(cadenceRegistryDecision(incomplete), {
    release: false,
    reason: "v0.510.0 is incomplete in public registries",
  });
  assert.deepEqual(cadenceRegistryDecision(null), {
    release: false,
    reason: "release registry preflight unavailable",
  });

  assert.equal(
    cadenceRegistryDecision(
      await priorReleaseCompleteness(["v0.510.0"], ["0.510.0"], async () => ({
        kind: "published",
      })),
    ),
    null,
  );
});
