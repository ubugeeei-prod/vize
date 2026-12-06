import type { BenchmarkSnapshot, MeasuredSurface, PortableSnapshot } from "./benchmark-types.ts";
import type { ShowcaseLocale } from "./benchmark-showcase-locales.ts";
import {
  diagnosticMismatch,
  diagnosticMismatchNote,
  mismatchCell,
} from "./benchmark-comparability.ts";
import { formatMs } from "./compare-tools.mjs";
import { table, RESULT_PATH } from "./published-snapshot-render.mjs";
import { SNAPSHOT_LOCALES, surfaceLabel } from "./published-snapshot-locales.mjs";
import { SHOWCASE_LOCALES } from "./benchmark-showcase-locales.ts";

const repository = "https://github.com/ubugeeei-prod/vize";
const pathFor = (locale: ShowcaseLocale) => (locale === "en" ? "" : `${locale}/`);
export const showcasePath = (locale: ShowcaseLocale) =>
  `docs/content/${pathFor(locale)}benchmarks.md`;

/** Keep parallel scaling out of the single-thread compiler, lint and format comparison. */
export function showcasePair(surface: MeasuredSurface, portable = false) {
  const single = !portable && ["compile", "large-compile", "lint", "fmt"].includes(surface.id);
  const baseline = surface.variants.find((row) => row.id === surface.baselineId);
  const vizeId = single ? surface.vizeSingleId : surface.vizeMaxId;
  const vize = surface.variants.find((row) => row.id === vizeId);
  if (single && (!baseline || !vize))
    throw new Error(`showcase: missing single-thread pair for ${surface.id}`);
  const ratio =
    !diagnosticMismatch(surface) &&
    baseline &&
    vize &&
    Number.isFinite(baseline.medianMs) &&
    baseline.medianMs > 0 &&
    Number.isFinite(vize.medianMs) &&
    vize.medianMs > 0
      ? baseline.medianMs / vize.medianMs
      : null;
  return { baseline, vize, ratio };
}

export function comparison(ratio: number | null | undefined, locale: ShowcaseLocale): string {
  const t = SHOWCASE_LOCALES[locale];
  if (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio <= 0) return t.unavailable;
  if (ratio === 1) return t.even;
  const value = ratio >= 1 ? ratio : 1 / ratio;
  let factor = value.toFixed(1);
  if (factor === "1.0") factor = value.toFixed(2);
  if (factor === "1.00") factor = String(value);
  return `${factor}× ${ratio >= 1 ? t.faster : t.slower}`;
}

function measuredTable(data: BenchmarkSnapshot, locale: ShowcaseLocale, portable = false): string {
  return table(
    SHOWCASE_LOCALES[locale].columns,
    data.surfaces.map((surface) => {
      const { baseline, vize, ratio } = showcasePair(surface, portable);
      return [
        surfaceLabel(surface, locale),
        surface.files.toLocaleString("en-US"),
        baseline?.label ?? "—",
        formatMs(baseline?.medianMs),
        formatMs(vize?.medianMs),
        diagnosticMismatch(surface) ? mismatchCell(surface, locale) : comparison(ratio, locale),
      ];
    }),
  );
}

function metadata(data: BenchmarkSnapshot, locale: ShowcaseLocale, rawPath: string): string {
  const t = SHOWCASE_LOCALES[locale];
  return [
    `**${t.date}:** ${data.generatedAt} · **${t.runner}:** \`${data.runner.label}\` (${data.runner.cpuCount} CPU, ${data.runner.arch}) · **${t.sample}:** ${data.settings.runs} / ${data.settings.warmups}.`,
    `[Actions](${data.commit.runUrl}) · [${t.sourceLink}](${repository}/commit/${data.commit.sha}) · [${t.raw}](${repository}/blob/main/${rawPath})`,
  ].join("\n\n");
}

/** One page from independently identified source and public-release measurements. */
export function showcasePage(
  data: BenchmarkSnapshot,
  portable: PortableSnapshot[],
  locale: ShowcaseLocale,
): string {
  const t = SHOWCASE_LOCALES[locale];
  const lines = [
    "---",
    `title: ${t.title}`,
    `description: ${JSON.stringify(t.intro)}`,
    "---",
    "",
    ...(locale === "en"
      ? []
      : ["<!-- Reviewed translation; source: benchmarks.md; scope: complete document -->", ""]),
    `# ${t.title}`,
    "",
    "<!-- Generated from benchmark JSON. Do not edit numbers by hand. -->",
    "",
    t.intro,
    "",
    `## ${t.linux}`,
    "",
    '<a id="sfc-compile"></a>',
    "",
    `${t.source} \`${data.versions.vize}\`.`,
    "",
    metadata(data, locale, RESULT_PATH),
    "",
    t.parallel,
    "",
    measuredTable(data, locale),
    "",
    ...data.surfaces
      .filter(diagnosticMismatch)
      .flatMap((surface) => [diagnosticMismatchNote(surface, locale), ""]),
    t.ratio,
    "",
    SNAPSHOT_LOCALES[locale].note,
    "",
    `[${t.evidence}](./architecture/performance-blacksmith.md)`,
    "",
  ];
  for (const result of portable) {
    const rawPath = `tools/benchmarks/results/portable-public-${result.runner.platform}.json`;
    const lockPath = rawPath.replace(/\.json$/, "/package-lock.json");
    const platform = { linux: "Linux", darwin: "macOS", win32: "Windows" }[result.runner.platform];
    lines.push(
      `## ${t.portable}: ${platform} · ${result.release}`,
      "",
      metadata(result, locale, rawPath),
      "",
      `**${t.versions}:** ${Object.entries(result.versions)
        .map(([name, version]) => `\`${name}@${version}\``)
        .join(" · ")}.`,
      "",
      `[${t.lock}](${repository}/blob/main/${lockPath}) · SHA-256: \`${result.packageLockSha256}\``,
      "",
      measuredTable(result, locale, true),
      "",
    );
  }
  lines.push(
    `## ${t.methods}`,
    "",
    t.scope,
    "",
    t.dev,
    "",
    `[${t.evidence}](./architecture/performance-blacksmith.md)`,
    "",
  );
  return lines.join("\n");
}

export function showcaseSources(
  data: BenchmarkSnapshot,
  portable: PortableSnapshot[],
): Map<string, string> {
  const sources = new Map<string, string>();
  for (const locale of Object.keys(SHOWCASE_LOCALES) as ShowcaseLocale[]) {
    sources.set(showcasePath(locale), showcasePage(data, portable, locale));
  }
  return sources;
}
