import type { BenchmarkSnapshot } from "./benchmark-types.ts";
import type { ShowcaseLocale } from "./benchmark-showcase-locales.ts";
import { publishedRatio } from "./benchmark-comparability.ts";
import { comparison } from "./benchmark-showcase.ts";
import { SHOWCASE_LOCALES } from "./benchmark-showcase-locales.ts";
import { surfaceLabel } from "./published-snapshot-locales.mjs";

/** A short intro whose numbers always come from the same complete snapshot. */
export function shortReadmeBenchmark(data: BenchmarkSnapshot): string {
  const rows = ["compile", "lint", "vite"].map((id) =>
    data.surfaces.find((surface) => surface.id === id)!,
  );
  const highlights = rows
    .map(
      (surface) =>
        `${surfaceLabel(surface, "en")} (${surface.files.toLocaleString("en-US")} files): **${comparison(surface.primarySpeedup, "en")}**`,
    )
    .join("; ");
  const slower = data.surfaces.filter((surface) => {
    const ratio = publishedRatio(surface);
    return ratio != null && ratio < 1;
  });
  return [
    "## Benchmarks",
    "",
    `${highlights}. Source build measured on synthetic Linux workloads, Vize max versus each recorded default/single-thread baseline, at [${data.commit.sha.slice(0, 12)}](https://github.com/ubugeeei-prod/vize/commit/${data.commit.sha}) (${data.generatedAt.slice(0, 10)}).`,
    "",
    ...(slower.length
      ? [
          `Slower in this run: ${slower.map((surface) => surfaceLabel(surface, "en")).join(", ")}.`,
          "",
        ]
      : []),
    "[Full benchmarks](https://vizejs.dev/benchmarks): every row, dev-server edits, public npm results on Linux/macOS/Windows, and reproducible methodology. Type-check comparisons with differing diagnostics are withheld; results depend on the workload.",
  ].join("\n");
}

/** One fixed source workload, with its recorded baseline and parallelism scope. */
export function heroBenchmarkSummary(data: BenchmarkSnapshot, locale: ShowcaseLocale): string {
  const surface = data.surfaces.find((row) => row.id === "compile");
  const baseline = surface?.variants.find((row) => row.id === surface.baselineId);
  if (!surface || !baseline || data.runner.platform !== "linux")
    throw new Error("benchmark hero requires the recorded Linux SFC compilation workload");
  const files = surface.files.toLocaleString("en-US");
  const ratio = comparison(surface.primarySpeedup, locale);
  return {
    en: `Linux · ${files} SFCs · Vize max: ${ratio} vs ${baseline.label}`,
    ja: `Linux・${files} SFC・Vize 最大並列: ${ratio}（比較: ${baseline.label}）`,
    "zh-CN": `Linux · ${files} 个 SFC · Vize 最大并行：${ratio}，对比 ${baseline.label}`,
    fr: `Linux · ${files} SFC · Vize max : ${ratio}, face à ${baseline.label}`,
    "pt-BR": `Linux · ${files} SFC · Vize máx.: ${ratio} vs ${baseline.label}`,
  }[locale];
}

/** Own generated benchmark actions, preserving the rest of each home page. */
export function homeBenchmarkAction(
  source: string,
  locale: ShowcaseLocale,
  data: BenchmarkSnapshot,
): string {
  const begin = "    # benchmark:hero:start";
  const end = "    # benchmark:hero:end";
  const action = [
    begin,
    "    - theme: alt",
    `      text: ${JSON.stringify(SHOWCASE_LOCALES[locale].title)}`,
    `      link: /${locale === "en" ? "" : locale + "/"}benchmarks.md`,
    "    - theme: alt",
    `      text: ${JSON.stringify(heroBenchmarkSummary(data, locale))}`,
    `      link: /${locale === "en" ? "" : locale + "/"}benchmarks.md#sfc-compile`,
    end,
  ].join("\n");
  if (source.includes(begin) || source.includes(end)) {
    const start = source.indexOf(begin);
    const finish = source.indexOf(end);
    if (
      start < 0 ||
      finish <= start ||
      source.indexOf(begin, start + 1) >= 0 ||
      source.indexOf(end, finish + 1) >= 0
    )
      throw new Error("benchmark hero: missing or ambiguous markers");
    return source.slice(0, start) + action + source.slice(finish + end.length);
  }
  const anchor = "\nfeatures:\n";
  const at = source.indexOf(anchor);
  if (at < 0 || source.indexOf(anchor, at + 1) >= 0)
    throw new Error("benchmark hero: missing or ambiguous features anchor");
  return source.slice(0, at) + "\n" + action + source.slice(at);
}
