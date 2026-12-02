import type { BenchmarkSnapshot, PortableSnapshot } from "./benchmark-types.ts";
import type { ShowcaseLocale } from "./benchmark-showcase-locales.ts";
import {
  diagnosticMismatch,
  diagnosticMismatchNote,
  mismatchCell,
  publishedRatio,
} from "./benchmark-comparability.ts";
import { getVariant } from "./compare-tools-report.mjs";
import { formatMs } from "./compare-tools.mjs";
import { table, RESULT_PATH } from "./published-snapshot-render.mjs";
import { SNAPSHOT_LOCALES, surfaceLabel } from "./published-snapshot-locales.mjs";
import { SHOWCASE_LOCALES } from "./benchmark-showcase-locales.ts";

const repository = "https://github.com/ubugeeei-prod/vize";
const chartIds = ["compile", "lint", "fmt", "vite", "nuxt"];
const pathFor = (locale: ShowcaseLocale) => (locale === "en" ? "" : `${locale}/`);
export const showcasePath = (locale: ShowcaseLocale) =>
  `docs/content/${pathFor(locale)}benchmarks.md`;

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

function measuredTable(data: BenchmarkSnapshot, locale: ShowcaseLocale): string {
  return table(
    SHOWCASE_LOCALES[locale].columns,
    data.surfaces.map((surface) => {
      const baseline = getVariant(surface, surface.baselineId);
      return [
        surfaceLabel(surface, locale),
        surface.files.toLocaleString("en-US"),
        baseline?.label ?? "—",
        formatMs(baseline?.medianMs),
        formatMs(getVariant(surface, surface.vizeMaxId)?.medianMs),
        diagnosticMismatch(surface)
          ? mismatchCell(surface, locale)
          : comparison(publishedRatio(surface), locale),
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
    t.chart,
    "",
    `<picture class="benchmark-chart"><source media="(max-width: 1279px)" srcset="/benchmarks/tool-comparison-${locale}-mobile.svg"><img src="/benchmarks/tool-comparison-${locale}.svg" alt="${escape(t.chart)}" style="width:100%;height:auto"></picture>`,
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
      measuredTable(result, locale),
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

const escape = (value: string | number) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      (
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }) as Record<
          string,
          string
        >
      )[char] ?? char,
  );

/** Paired duration bars; each workload has its own scale and includes slowdowns. */
export function showcaseChart(
  data: BenchmarkSnapshot,
  locale: ShowcaseLocale,
  mobile = false,
): string {
  const t = SHOWCASE_LOCALES[locale];
  const surfaces = chartIds.map((id) => data.surfaces.find((surface) => surface.id === id)!);
  const width = mobile ? 320 : 960;
  const height = (mobile ? 80 : 52) + surfaces.length * (mobile ? 152 : 104);
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc">`,
    `<title id="title">${escape(t.title)}</title><desc id="desc">${escape(t.chart)}</desc>`,
    `<style>text{font:16px system-ui,sans-serif;fill:#e2e8f0}.label{font-weight:600}.muted{fill:#cbd5e1;${mobile ? "" : "font-size:14px;"}}.meta{font-size:${mobile ? 16 : 14}px}</style>`,
    `<rect width="${width}" height="${height}" rx="16" fill="#0f172a"/>`,
  ];
  if (mobile)
    lines.push(
      `<text class="meta" x="24" y="28">${escape(data.runner.label)}</text>`,
      `<text class="meta" x="24" y="50">${escape(data.generatedAt.slice(0, 10))}</text>`,
    );
  else
    lines.push(
      `<text x="24" y="30">${escape(data.runner.label)} · ${escape(data.generatedAt.slice(0, 10))}</text>`,
    );
  for (const [index, surface] of surfaces.entries()) {
    const baseline = surface.variants.find((variant) => variant.id === surface.baselineId)!;
    const vize = surface.variants.find((variant) => variant.id === surface.vizeMaxId)!;
    const max = Math.max(baseline.medianMs, vize.medianMs);
    const y = (mobile ? 80 : 68) + index * (mobile ? 152 : 104);
    lines.push(
      `<text class="label" x="24" y="${y}">${escape(surfaceLabel(surface, locale))} · ${surface.files.toLocaleString("en-US")}</text>`,
    );
    if (mobile) {
      for (const [offset, variant, fill] of [
        [24, baseline, "#64748b"],
        [86, vize, "#38bdf8"],
      ] as const) {
        const barWidth = max > 0 ? (272 * variant.medianMs) / max : 0;
        lines.push(
          `<text class="muted" x="24" y="${y + offset}">${escape(variant.label)}</text>`,
          `<rect x="24" y="${y + offset + 8}" width="${barWidth.toFixed(2)}" height="12" rx="3" fill="${fill}"/>`,
          `<text class="muted" x="24" y="${y + offset + 37}">${escape(formatMs(variant.medianMs))}${offset === 86 ? ` · ${escape(comparison(surface.primarySpeedup, locale))}` : ""}</text>`,
        );
      }
    } else {
      for (const [offset, variant, fill] of [
        [10, baseline, "#64748b"],
        [40, vize, "#38bdf8"],
      ] as const) {
        const barWidth = max > 0 ? (430 * variant.medianMs) / max : 0;
        lines.push(
          `<rect x="24" y="${y + offset}" width="${barWidth.toFixed(2)}" height="20" rx="3" fill="${fill}"/>`,
          `<text class="muted" x="476" y="${y + offset + 16}">${escape(variant.label)} ${escape(formatMs(variant.medianMs))}${offset === 40 ? ` · ${escape(comparison(surface.primarySpeedup, locale))}` : ""}</text>`,
        );
      }
    }
  }
  return `${lines.join("\n")}\n</svg>\n`;
}

export function showcaseSources(
  data: BenchmarkSnapshot,
  portable: PortableSnapshot[],
): Map<string, string> {
  const sources = new Map<string, string>();
  for (const locale of Object.keys(SHOWCASE_LOCALES) as ShowcaseLocale[]) {
    sources.set(showcasePath(locale), showcasePage(data, portable, locale));
    sources.set(
      `docs/public/benchmarks/tool-comparison-${locale}.svg`,
      showcaseChart(data, locale),
    );
    sources.set(
      `docs/public/benchmarks/tool-comparison-${locale}-mobile.svg`,
      showcaseChart(data, locale, true),
    );
  }
  return sources;
}
