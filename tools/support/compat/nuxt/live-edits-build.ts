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
import { sourceCli } from "./javascript-workspace-cli.ts";
import { runProduction } from "./live-edits-production.ts";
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

/** Stage one private consumer and bind its processes to the source addon. */
function stage(cohort: Cohort, name: string) {
  const artifacts = path.join(output, name);
  fs.mkdirSync(artifacts);
  const parent = path.join(staging, name);
  fs.mkdirSync(parent);
  const workspace = stageCohort(root, parent, cohort);
  const binding = custody && bindCohort(custody, artifacts);
  const preload = fileURLToPath(new URL("./source-binding-preload.cjs", import.meta.url));
  const environment: NodeJS.ProcessEnv = binding
    ? {
        VIZE_NUXT_NATIVE_CUSTODY: binding.configuration,
        NODE_OPTIONS: `--require=${JSON.stringify(preload)}`,
      }
    : { VIZE_LIVE_STOCK: "1" };
  return { artifacts, workspace, binding, environment };
}

async function development(cohort: Cohort, browser: Browser) {
  const { artifacts, workspace, binding, environment } = stage(cohort, cohort.id);
  const host = await startHost(cohort, workspace, artifacts, environment);
  try {
    const { observations, edited } = await runEdits(cohort, workspace, host, browser, artifacts);
    return {
      versions: cohort.versions,
      observations,
      nativeEvents:
        binding && custody ? verifySourceCompiles(binding.calls, custody, edited) : undefined,
    };
  } finally {
    await stopHost(host);
  }
}

async function production(cohort: Cohort, browser: Browser) {
  const { artifacts, workspace, binding, environment } = stage(cohort, `${cohort.id}-production`);
  // CI checks with the CLI built from this source, a local run with the installed one.
  const cli = process.env.GITHUB_SHA
    ? sourceCli(root, artifacts)
    : path.join(workspace, "node_modules/.bin/vize");
  const result = await runProduction(
    cohort,
    workspace,
    browser,
    artifacts,
    environment,
    stock ? undefined : cli,
  );
  const nativeEvents =
    binding && custody ? verifySourceCompiles(binding.calls, custody, []) : undefined;
  return { ...result, nativeEvents };
}

const browser = await loadChromium(root).launch();
try {
  const selected = cohorts.filter((cohort) => !only || cohort.id === only);
  assert.ok(selected.length > 0);
  const tasks = selected.flatMap((cohort) => [
    { name: cohort.id, run: () => development(cohort, browser) },
    ...(cohort.vapor
      ? [{ name: `${cohort.id}-production`, run: () => production(cohort, browser) }]
      : []),
  ]);
  const started = performance.now();
  const results = await Promise.all(
    tasks.map(async ({ name, run }) => {
      try {
        const result = await run();
        return { name, milliseconds: Math.round(performance.now() - started), ...result };
      } catch (error) {
        return { name, error: error instanceof Error ? error.stack : String(error) };
      }
    }),
  );
  fs.writeFileSync(
    path.join(output, "result.json"),
    JSON.stringify({ stock, source: custody?.source ?? null, results }, null, 2) + "\n",
  );
  const failures = results.filter((result) => "error" in result);
  for (const failure of failures) console.error(failure);
  if (!stock)
    for (const { name } of failures) {
      if (!["nuxt4", "nuxt-vapor"].includes(name)) continue;
      try {
        execFileSync(
          process.execPath,
          [fileURLToPath(import.meta.url), path.join(output, `stock-${name}`), "--stock", name],
          { stdio: "inherit", timeout: 180_000 },
        );
      } catch (error) {
        console.error("Stock comparison", name, String(error));
      }
    }
  assert.equal(failures.length, 0, "every live-edit cohort must pass");
  console.log(`Live edits passed in ${tasks.map(({ name }) => name).join(", ")}`);
} finally {
  await browser.close();
  fs.rmSync(staging, { recursive: true, force: true });
}
