/** Read only five preregistered remote artifacts. Never execute their programs. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkedZip, inspectArchive } from "./archive.ts";
import { codegen } from "./codegen.ts";
import { correctness } from "./correctness.ts";
import { controller, Evidence } from "./evidence.ts";
import { inspectElfs } from "./elf.ts";
import { metadata, policies } from "./policy.ts";
import { Budget, decode, fileImage, remaining, save, treeBytes } from "./state.ts";
import { download, request, requestJSON } from "./transport.ts";
export async function main(): Promise<void> {
  const [key, ...extra] = process.argv.slice(2);
  assert(key && extra.length === 0);
  const policy = policies.find((p) => p.key === key);
  assert(policy, "unregistered artifact case");
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  remaining();
  const root = resolve("artifact-reader-work");
  assert(!existsSync(root));
  const baseline = treeBytes(process.cwd()),
    budget = new Budget(baseline),
    out = join(root, "inspection");
  mkdirSync(out, { recursive: true });
  const zip = join(root, "original.zip");
  let phase = "metadata";
  try {
    save(
      join(out, "reader-context.json"),
      {
        case: key,
        readerSource: process.env.GITHUB_SHA ?? null,
        readerRun: process.env.GITHUB_RUN_ID ?? null,
        node: process.version,
        policy,
        budget: {
          managedBaselineBytes: baseline,
          capsMiB: { zip: 400, elf: 448, text: 32, protocol: 64, total: 944 },
          transportSeconds: 180,
          jobMinutes: 30,
          workMinutes: 25,
          packagingMinutes: 5,
        },
        limits: "historical bytes only; no new source/default/performance/fullCI qualification",
      },
      budget,
    );
    const run = await requestJSON(`actions/runs/${policy.run}`, "producer-run", out, budget),
      artifact = await requestJSON(
        `actions/artifacts/${policy.artifact}`,
        "producer-artifact",
        out,
        budget,
      ),
      job = await requestJSON(`actions/jobs/${policy.job}`, "producer-job", out, budget);
    metadata(policy, run, artifact, job);
    const jobLog =
      policy.outcome === "failure"
        ? decode(await request(`actions/jobs/${policy.job}/logs`, "producer-job-log", out, budget))
        : null;
    phase = "one bounded complete ZIP transfer";
    await download(policy, zip, out, budget);
    assert.deepEqual(await fileImage(zip), { bytes: policy.bytes, sha256: policy.sha256 });
    save(
      join(out, "authenticated-zip.json"),
      { artifact: policy.artifact, bytes: policy.bytes, sha256: policy.sha256, fullBody: true },
      budget,
    );
    phase = "complete archive payload inspection";
    const entry = checkedZip(zip),
      members = await inspectArchive(zip, entry, out, budget),
      evidence = new Evidence(out, members);
    const controllerImages = await controller(evidence, policy);
    phase = "exact historical packet/source/process custody";
    const custody =
      policy.outcome === "success"
        ? correctness(evidence, policy)
        : codegen(evidence, policy, jobLog!);
    save(join(out, "custody.json"), custody, budget);
    phase = "sequential actual ELF and text inspection";
    const elfInspection = await inspectElfs(
      zip,
      entry,
      custody.elfs,
      policy,
      join(out, "elf"),
      budget,
    );
    assert.equal(budget.totals.elf, 0);
    assert.deepEqual(await fileImage(zip), { bytes: policy.bytes, sha256: policy.sha256 });
    const summary = {
      status: "PASS",
      scope:
        "archive authentication and read-only inspection; no product reexecution, source-cost, performance, allocation, release, integration or fullCI clearance",
      case: key,
      originalRun: policy.run,
      artifact: policy.artifact,
      originalJobOutcome: policy.outcome,
      controller: policy.controller,
      fullZip: { bytes: policy.bytes, sha256: policy.sha256 },
      archiveMembers: members.size,
      controllerImages,
      custody,
      elfInspection,
      managedDisk: {
        actualBytesBeforeSummary: treeBytes(root) + baseline,
        ledgerBeforeSummary: { ...budget.totals },
        highWaterBytesBeforeSummary: budget.highWater,
        ceilingBytes: 944 * 1024 * 1024,
        finalSummaryCharge: "charged and refused before writing under the same ledger",
      },
    };
    assert(summary.managedDisk.actualBytesBeforeSummary <= summary.managedDisk.ceilingBytes);
    remaining();
    save(join(out, "summary.json"), summary, budget);
    assert(treeBytes(root) + baseline <= summary.managedDisk.ceilingBytes);
    remaining();
    console.log(JSON.stringify(summary));
  } catch (error: unknown) {
    const failure = {
      status: "HOLD",
      phase,
      error: error instanceof Error ? error.message : String(error),
      policy,
      partialOnly: true,
      ledger: budget.totals,
      highWaterBytes: budget.highWater,
      originalArchivesUntouched: true,
    };
    save(join(out, "refusal.json"), failure, budget);
    console.error(JSON.stringify(failure));
    process.exitCode = 1;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
