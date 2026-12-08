import type { BenchmarkSnapshot } from "./benchmark-types.ts";
import type { ShowcaseLocale } from "./benchmark-showcase-locales.ts";
import { publishedRatio } from "./benchmark-comparability.ts";
import {
  comparison,
  comparisonWith,
  showcasePair,
  typecheckHighlight,
} from "./benchmark-showcase.ts";
import { formatMs } from "./compare-tools.mjs";
import { CHART_TEXT, parallelPair, readmeChart, speedRatio } from "./benchmark-charts.ts";
import { SHOWCASE_LOCALES } from "./benchmark-showcase-locales.ts";
import { surfaceLabel } from "./published-snapshot-locales.mjs";

/** A short intro whose numbers always come from the same complete snapshot. */
export function shortReadmeBenchmark(data: BenchmarkSnapshot): string {
  const rows = ["compile", "lint", "fmt", "vite"].map((id) =>
    data.surfaces.find((surface) => surface.id === id)!,
  );
  const highlights = rows
    .map((surface) => {
      const parallel = parallelPair(surface, "en");
      const allCores = parallel ? speedRatio(parallel.baseline, parallel.vize) : null;
      return `${surfaceLabel(surface, "en")} (${surface.files.toLocaleString("en-US")} files): **${comparison(showcasePair(surface).ratio, "en")}**${allCores == null ? "" : ` on one thread each, **${comparison(allCores, "en")}** on all ${data.runner.cpuCount} cores`}`;
    })
    .join("; ");
  const slower = data.surfaces.filter((surface) => {
    const ratio = publishedRatio(surface);
    return ratio != null && ratio < 1;
  });
  const typecheck = typecheckHighlight(data);
  const checkSurface = data.surfaces.find((surface) => surface.id === "check");
  const typecheckClaim =
    typecheck?.vsVueTsc != null && checkSurface
      ? ` Type check (${checkSurface.files.toLocaleString("en-US")} files) with \`tsrs --fast\` + Vize Content Mapper: **${comparisonWith(typecheck.vsVueTsc, typecheck.vueTsc, "en")}** than vue-tsc${typecheck.vueTsc?.unfinished ? ` (vue-tsc did not finish: ${{ "out-of-memory": "out of memory", crashed: "crashed" }[typecheck.vueTsc.unfinished.kind] ?? "time limit"} after ${formatMs(typecheck.vueTsc.medianMs)})` : ""}${typecheck.vsSameEngine != null ? ` and **${comparison(typecheck.vsSameEngine, "en")}** than the same \`tsrs --fast\` with \`@vue/content-mapper\`` : ""}.`
      : "";
  return [
    "## Benchmarks",
    "",
    readmeChart("overview", CHART_TEXT.en.overview),
    "",
    ...(checkSurface && typecheck
      ? [
          readmeChart(
            "typecheck",
            CHART_TEXT.en.typecheck(checkSurface.files.toLocaleString("en-US")),
          ),
          "",
        ]
      : []),
    `${highlights}.${typecheckClaim} Synthetic Linux workloads, source build at [${data.commit.sha.slice(0, 12)}](https://github.com/ubugeeei-prod/vize/commit/${data.commit.sha}) (${data.generatedAt.slice(0, 10)}). Compiler, lint and format compare one thread each and each tool's parallel mode (Prettier has none). Lint compares ESLint Vue recommended (API) with Vize ecosystem (CLI); rule sets and startup boundaries differ. Build rows retain the recorded configuration; Vite precompiles one full batch.`,
    "",
    ...(slower.length
      ? [
          `Slower in this run: ${slower.map((surface) => surfaceLabel(surface, "en")).join(", ")}.`,
          "",
        ]
      : []),
    "[Full benchmarks](https://vizejs.dev/benchmarks): every row, dev-server edits, public npm results on Linux/macOS/Windows, and reproducible methodology. Type-check speedup ratios are withheld when diagnostics differ; results depend on the workload.",
  ].join("\n");
}

/** One fixed source workload, with its recorded baseline and parallelism scope. */
export function heroBenchmarkSummary(data: BenchmarkSnapshot, locale: ShowcaseLocale): string {
  const surface = data.surfaces.find((row) => row.id === "compile");
  const pair = surface ? showcasePair(surface) : undefined;
  const baseline = pair?.baseline;
  if (!surface || !pair || !baseline || data.runner.platform !== "linux")
    throw new Error("benchmark hero requires the recorded Linux SFC compilation workload");
  const files = surface.files.toLocaleString("en-US");
  const ratio = comparison(pair.ratio, locale);
  return {
    en: `Linux · ${files} SFCs · 1T: ${ratio} vs ${baseline.label}`,
    ja: `Linux・${files} SFC・1T: ${ratio}（比較: ${baseline.label}）`,
    "zh-CN": `Linux · ${files} 个 SFC · 1T：${ratio}，对比 ${baseline.label}`,
    fr: `Linux · ${files} SFC · 1T : ${ratio}, face à ${baseline.label}`,
    "pt-BR": `Linux · ${files} SFC · 1T: ${ratio} vs ${baseline.label}`,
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
