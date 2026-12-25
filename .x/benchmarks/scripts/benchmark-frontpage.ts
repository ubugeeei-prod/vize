import type { BenchmarkSnapshot } from "./benchmark-types.ts";
import type { ShowcaseLocale } from "./benchmark-showcase-locales.ts";
import { publishedRatio } from "./benchmark-comparability.ts";
import { comparison, showcasePair } from "./benchmark-showcase.ts";
import {
  CHART_TEXT,
  formatTime,
  parallelPair,
  readmeChart,
  type ChartVariant,
} from "./benchmark-charts.ts";
import { SHOWCASE_LOCALES } from "./benchmark-showcase-locales.ts";
import { surfaceLabel } from "./published-snapshot-locales.mjs";

/** A short intro whose numbers always come from the same complete snapshot. */
export function shortReadmeBenchmark(data: BenchmarkSnapshot): string {
  const slower = data.surfaces.filter((surface) => {
    const ratio = publishedRatio(surface);
    return ratio != null && ratio < 1;
  });
  const checkSurface = data.surfaces.find((surface) => surface.id === "check");
  const seconds = (surface: string, pair: { baseline: ChartVariant; vize: ChartVariant }) =>
    `${surface} ${formatTime(pair.baseline)} → ${formatTime(pair.vize)}`;
  const allCores = data.surfaces.flatMap((surface) => {
    const pair = parallelPair(surface);
    return pair ? [seconds(surfaceLabel(surface, "en"), pair)] : [];
  });
  return [
    "## Benchmarks",
    "",
    readmeChart("overview", CHART_TEXT.en.overview),
    "",
    ...(checkSurface
      ? [
          readmeChart(
            "typecheck",
            CHART_TEXT.en.typecheck(checkSurface.files.toLocaleString("en-US")),
          ),
          "",
        ]
      : []),
    `Generated Vue components on a ${data.runner.cpuCount}-core Linux machine: medians of ${data.settings.runs} runs, built from [${data.commit.sha.slice(0, 12)}](https://github.com/ubugeeei-prod/vize/commit/${data.commit.sha}) on ${data.generatedAt.slice(0, 10)}. Compile, lint and format use one thread each. With each tool's parallel mode on all ${data.runner.cpuCount} cores, from the existing tool to Vize: ${allCores.join(", ")} (Prettier has no parallel mode).`,
    "",
    "Your project will differ. The lint rule sets are similar, not equal, and vue-tsc runs the JavaScript version of TypeScript while the other checkers are native.",
    "",
    ...(slower.length
      ? [
          `Slower in this run: ${slower.map((surface) => surfaceLabel(surface, "en")).join(", ")}.`,
          "",
        ]
      : []),
    "[Full benchmarks](https://vizejs.dev/benchmarks): every row, dev-server edits, public npm results on Linux/macOS/Windows, and how to reproduce them.",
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
