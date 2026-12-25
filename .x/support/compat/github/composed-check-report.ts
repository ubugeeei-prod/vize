import path from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalSourceReport } from "./canonical-corpus-selection.mjs";
import { sourceOutputPacket, sourceReportJobs } from "./composed-check-packet.ts";
import { aggregateCheckReportResults, type GateReport } from "./require-needs-success.ts";
import { requireRustTier } from "./require-rust-tier.ts";

type JobResult = { result: string; outputs?: Record<string, string> };

function inScope<T>(label: string, run: () => T, outer?: GateReport): T {
  try {
    return run();
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    const parent = outer?.exitCode === 1 ? `\n${outer.message}` : "";
    throw new Error(`${label}: ${detail}${parent}`, { cause });
  }
}

/** Execute the existing Rust, source and outer authorities in one report job. */
export function composeCheckReport(needs: unknown, event: unknown): GateReport {
  const outer = inScope("Check", () => aggregateCheckReportResults(needs, event));
  if (event !== "pull_request" && event !== "merge_group")
    throw new Error("Composed source report requires a pull request or merge group");
  const all = needs as Record<string, unknown>;
  const source = all["pr-source-checks"];
  if (!source || typeof source !== "object" || Array.isArray(source))
    throw new Error("Missing source workflow job: pr-source-checks");
  const packet = inScope(
    "Source workflow outputs",
    () => sourceOutputPacket((source as { outputs?: unknown }).outputs),
    outer,
  );
  const rustSource = inScope("Rust source", () =>
    requireRustTier(
      event,
      packet["rust-source-run"],
      {
        "merge-rust-differential": { result: packet["rust-source-differential"] },
        "pr-rust-build": { result: packet["rust-source-build"] },
      },
      "source",
    ),
  );
  const rustProducts = inScope("Rust products", () =>
    requireRustTier(
      event,
      packet["rust-products-run"],
      {
        "pr-rust-shard": { result: packet["rust-products-cohort"] },
        "rust-feature-tests": { result: packet["rust-products-features"] },
      },
      "products",
      packet["rust-products-features-required"],
    ),
  );
  const sourceNeeds = Object.fromEntries(
    sourceReportJobs.map((job) => [job, { result: packet[`${job}-result`] }]),
  ) as Record<string, JobResult>;
  sourceNeeds["pr-source-plan"].outputs = {
    "canonical-corpus": packet["canonical-corpus-required"],
  };
  const products = inScope("Source products", () => canonicalSourceReport(sourceNeeds, event));
  const reports = [
    ["Rust source", rustSource],
    ["Rust products", rustProducts],
    ["Source products", products],
    ["Check", outer],
  ] as const;
  return {
    exitCode: reports.some(([, report]) => report.exitCode !== 0) ? 1 : 0,
    message: reports.map(([name, report]) => `${name}:\n${report.message}`).join("\n"),
  };
}

function main(): void {
  if (process.argv.length !== 2) throw new Error("The composed Check report takes no arguments");
  const raw = process.env.NEEDS_JSON;
  if (!raw) throw new Error("NEEDS_JSON is required for the composed Check report");
  const result = composeCheckReport(JSON.parse(raw) as unknown, process.env.GITHUB_EVENT_NAME);
  process.stdout.write(result.message + "\n");
  process.exitCode = result.exitCode;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
