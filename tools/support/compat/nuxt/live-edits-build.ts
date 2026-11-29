// Edit a running Nuxt 3, Nuxt 4, Nuxt 5, Vapor and Vite+ application and require the
// browser and server observations that Vue's own toolchain gives for each edit.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadChromium } from "./host-types.ts";
import type { Browser } from "./host-types.ts";
import {
  bindCohort,
  cohorts,
  stageCohort,
  startHost,
  stopHost,
  verifySourceCompiles,
} from "./live-edits-hosts.ts";
import type { Cohort } from "./live-edits-hosts.ts";
import { runEdits } from "./live-edits-steps.ts";
import { readSourceBindingCustody } from "./source-binding.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const [destination, custodyPath, only] = process.argv.slice(2);
// Vue's own compiler in the same hosts: the reference the expectations come from.
const stock = custodyPath === "--stock";
assert.ok(destination && custodyPath, "usage: live-edits-build.ts OUTPUT CUSTODY|--stock [COHORT]");
const output = path.resolve(destination);
assert.equal(fs.existsSync(output), false, "retain a fresh packet");
fs.mkdirSync(output, { recursive: true });
const custody = stock ? undefined : readSourceBindingCustody(custodyPath);
if (custody) {
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  assert.equal(custody.source.head, head);
}
// The consumers copy whole dependency graphs, so they stay out of the packet.
const staging = fs.mkdtempSync(path.join(path.dirname(output), "live-edits-"));

async function run(cohort: Cohort, browser: Browser) {
  const artifacts = path.join(output, cohort.id);
  fs.mkdirSync(artifacts);
  const workspace = stageCohort(root, staging, cohort);
  const binding = custody && bindCohort(custody, artifacts);
  const preload = fileURLToPath(new URL("./source-binding-preload.cjs", import.meta.url));
  const host = await startHost(
    cohort,
    workspace,
    artifacts,
    binding
      ? {
          VIZE_NUXT_NATIVE_CUSTODY: binding.configuration,
          NODE_OPTIONS: `--require=${JSON.stringify(preload)}`,
        }
      : { VIZE_LIVE_STOCK: "1" },
  );
  try {
    const started = performance.now();
    const { observations, edited } = await runEdits(cohort, workspace, host, browser, artifacts);
    return {
      cohort: cohort.id,
      versions: cohort.versions,
      milliseconds: Math.round(performance.now() - started),
      observations,
      nativeEvents:
        binding && custody ? verifySourceCompiles(binding.calls, custody, edited) : undefined,
    };
  } finally {
    await stopHost(host);
  }
}

const browser = await loadChromium(root).launch();
try {
  const selected = cohorts.filter((cohort) => !only || cohort.id === only);
  assert.ok(selected.length > 0);
  const settled = await Promise.allSettled(selected.map((cohort) => run(cohort, browser)));
  const results = settled.map((result, index) =>
    result.status === "fulfilled"
      ? result.value
      : { cohort: selected[index].id, error: String(result.reason?.stack ?? result.reason) },
  );
  fs.writeFileSync(
    path.join(output, "result.json"),
    JSON.stringify({ stock, source: custody?.source ?? null, results }, null, 2) + "\n",
  );
  const failures = results.filter((result) => "error" in result);
  for (const failure of failures) console.error(failure);
  assert.equal(failures.length, 0, "every live-edit cohort must pass");
  console.log(`Live edits passed in ${selected.map((cohort) => cohort.id).join(", ")}`);
} finally {
  await browser.close();
  fs.rmSync(staging, { recursive: true, force: true });
}
