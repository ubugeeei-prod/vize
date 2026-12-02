/** Fixed, compact outputs published by the source and nested Rust workflows. */
export const sourceReportJobs = [
  "pr-source-plan",
  "pr-rust-source",
  "pr-rust-products",
  "pr-js-packages",
  "pr-native-runtime",
  "pr-playground-test",
  "nuxt-module-qualification",
  "canonical-corpus",
  "ci-selection-tests",
  "wasm-release-check",
  "affected-tooling-report",
] as const;

export const sourceOutputKeys = [
  "pr-source-plan-result",
  "pr-rust-source-result",
  "pr-rust-products-result",
  "pr-js-packages-result",
  "pr-native-runtime-result",
  "pr-playground-test-result",
  "nuxt-module-qualification-result",
  "canonical-corpus-result",
  "ci-selection-tests-result",
  "wasm-release-check-result",
  "affected-tooling-report-result",
  "canonical-corpus-required",
  "rust-source-run",
  "rust-source-build",
  "rust-source-differential",
  "rust-products-run",
  "rust-products-cohort",
  "rust-products-features",
  "rust-products-features-required",
] as const;

type SourceOutputKey = (typeof sourceOutputKeys)[number];
export type SourceOutputPacket = Readonly<Record<SourceOutputKey, string>>;

const flags: ReadonlySet<string> = new Set([
  "canonical-corpus-required",
  "rust-source-run",
  "rust-products-run",
  "rust-products-features-required",
]);
const results = new Set(["success", "failure", "cancelled", "skipped"]);

/** No default can turn an absent or truncated workflow output into acceptance. */
export function sourceOutputPacket(value: unknown): SourceOutputPacket {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Missing source workflow result outputs");
  const fields = value as Record<string, unknown>;
  for (const field of sourceOutputKeys) {
    if (!Object.hasOwn(fields, field))
      throw new Error(`Missing source workflow result output: ${field}`);
    const raw = fields[field];
    const valid = flags.has(field) ? raw === "true" || raw === "false" : results.has(raw as string);
    if (typeof raw !== "string" || !valid)
      throw new Error(`Invalid source workflow result output: ${field}`);
  }
  for (const field of Object.keys(fields))
    if (!sourceOutputKeys.includes(field as SourceOutputKey))
      throw new Error(`Unexpected source workflow result output: ${field}`);
  return fields as SourceOutputPacket;
}
