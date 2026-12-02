/** The source-owned quiet text summary; only its five Duration Debug fields vary. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { exactKeys, object, sha, strings, type CampaignPlan } from "./cache-campaign-schema.ts";

type Counts = Pick<CampaignPlan["corpus"], "fileCount" | "errorCount" | "warningCount">;
const durationNames = ["total", "collect", "imports", "gen", "corsa"] as const;

export function advisorySummaryTemplate(counts: Counts): string {
  const status = counts.errorCount > 0 ? "✗" : "✓";
  const errors =
    counts.errorCount > 0 ? `  ${counts.errorCount} error(s)\n` : "  No type errors found!\n";
  const warnings = counts.warningCount > 0 ? `  ${counts.warningCount} warning(s)\n` : "";
  return `\n${status} Type checked ${counts.fileCount} files in <total> (collect: <collect>, imports: <imports>, gen: <gen>, corsa: <corsa>)\n${errors}${warnings}`;
}

export function authenticateAdvisorySummary(stdout: string | Uint8Array, counts: Counts): string {
  const text = typeof stdout === "string" ? stdout : Buffer.from(stdout).toString("utf8");
  const template = advisorySummaryTemplate(counts);
  let pattern = template.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const duration = "((?:0|[1-9][0-9]*)\\.[0-9]{2}(?:ns|µs|ms|s))";
  for (const name of durationNames) pattern = pattern.replace(`<${name}>`, duration);
  const match = new RegExp(`^${pattern}$`, "u").exec(text);
  assert(match && match[0] === text, "default summary differs from source-owned grammar/counts");
  for (let index = 1; index <= durationNames.length; index++) {
    const value = match[index]!;
    const number = Number(value.replace(/(?:ns|µs|ms|s)$/u, ""));
    assert(Number.isFinite(number) && number >= 0, "invalid default summary Duration value");
  }
  return template;
}

export function advisoryAnchors(plan: CampaignPlan): { invocation: Buffer; stdout: Buffer } {
  const invocation = readFileSync(new URL("./original-advisory-invocation.json", import.meta.url));
  const stdout = readFileSync(new URL("./original-advisory-stdout.txt", import.meta.url));
  assert.equal(
    sha(invocation),
    plan.advisoryMatching.originalInvocationSha256,
    "original advisory invocation changed",
  );
  assert.equal(
    sha(stdout),
    plan.advisoryMatching.originalStdoutSha256,
    "original advisory stdout changed",
  );
  authenticateAdvisorySummary(stdout, { fileCount: 1001, errorCount: 700, warningCount: 0 });
  const receipt: unknown = JSON.parse(invocation.toString("utf8"));
  object(receipt, "original invocation must be an object");
  object(receipt.command, "original command missing");
  strings(receipt.command.args, "original arguments missing");
  assert(typeof receipt.command.cwd === "string");
  const backend = receipt.command.args[9];
  assert(typeof backend === "string");
  assert.deepEqual(receipt.command.args, [
    "check",
    ".",
    "--quiet",
    "--servers",
    "1",
    "--tsconfig",
    join(receipt.command.cwd, "tsconfig.json"),
    "--no-config",
    "--corsa-path",
    backend,
  ]);
  object(receipt.command.env, "original environment missing");
  exactKeys(
    receipt.command.env,
    ["NO_COLOR", "VIZE_BENCH", "LC_ALL", "LANG", "PATH", "HOME", "GOMAXPROCS", "RAYON_NUM_THREADS"],
    "original environment drifted",
  );
  for (const [key, value] of Object.entries({
    NO_COLOR: "1",
    VIZE_BENCH: "1",
    LC_ALL: "C",
    LANG: "C",
    GOMAXPROCS: "8",
    RAYON_NUM_THREADS: "1",
  }))
    assert.equal(receipt.command.env[key], value);
  assert.equal(receipt.status, 1);
  assert.equal(receipt.signal, null);
  assert.equal(receipt.error, null);
  return { invocation, stdout };
}
