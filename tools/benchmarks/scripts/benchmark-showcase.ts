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
const chartIds = ["compile", "lint", "fmt", "vite", "nuxt"];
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
    t.chart,
    "",
    `<picture class="benchmark-chart"><source media="(max-width: 1439px)" srcset="/benchmarks/tool-comparison-${locale}-mobile.svg"><img src="/benchmarks/tool-comparison-${locale}.svg" alt="${escape(t.chart)}" style="width:100%;height:auto"></picture>`,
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

/** Paired durations in the site's monochrome editorial typography and palette. */
export function showcaseChart(
  data: BenchmarkSnapshot,
  locale: ShowcaseLocale,
  mobile = false,
): string {
  const t = SHOWCASE_LOCALES[locale];
  const surfaces = chartIds.map((id) => data.surfaces.find((surface) => surface.id === id)!);
  const width = mobile ? 320 : 960;
  const step = mobile ? 208 : 144;
  const top = mobile ? 84 : 68;
  const height = top + surfaces.length * step - 12;
  // Match docs/vite.config.ts and the square, rule-led docs/theme/style.css.
  // Embedded SVG color-scheme follows the page's explicit theme via its picture.
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc">`,
    `<title id="title">${escape(t.title)}</title><desc id="desc">${escape(t.chart)}</desc>`,
    `<style>:root{--ink:#121212;--muted:#5a5750;--rule:#c6c2b6;--paper:#f4f1e9}text{font:16px 'Helvetica Neue',Helvetica,Arial,'Noto Sans CJK JP','Hiragino Kaku Gothic ProN','Yu Gothic',system-ui,sans-serif;fill:var(--ink)}.label{font-size:${mobile ? 18 : 20}px;font-weight:600;letter-spacing:-.02em}.muted{fill:var(--muted)}.meta{font:14px 'JetBrains Mono',ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,monospace;fill:var(--muted)}.ratio{font-size:18px;font-weight:500;letter-spacing:-.02em}.rule{stroke:var(--rule)}.baseline{fill:none;stroke:var(--muted)}.vize{fill:var(--ink)}.paper{fill:var(--paper)}@media(prefers-color-scheme:dark){:root{--ink:#e8e4dc;--muted:#aba79e;--rule:#4b4942;--paper:#141414}}</style>`,
    `<rect class="paper" width="${width}" height="${height}"/>`,
    `<path class="rule" d="M0 .5H${width}"/>`,
    `<text class="meta" x="2" y="28">${escape(data.runner.label)}${mobile ? "" : ` · ${escape(data.generatedAt.slice(0, 10))}`}</text>`,
  ];
  if (mobile)
    lines.push(`<text class="meta" x="2" y="50">${escape(data.generatedAt.slice(0, 10))}</text>`);
  for (const [index, surface] of surfaces.entries()) {
    const { baseline, vize, ratio } = showcasePair(surface);
    if (!baseline || !vize) throw new Error(`showcase: missing chart pair for ${surface.id}`);
    const max = Math.max(baseline.medianMs, vize.medianMs);
    const y = top + index * step;
    lines.push(
      `<text class="label" x="2" y="${y}">${escape(surfaceLabel(surface, locale))}${mobile ? "" : ` · ${surface.files.toLocaleString("en-US")}`}</text>`,
      `<text class="ratio" x="${width - 2}" y="${y + (mobile ? 26 : 0)}" text-anchor="end">${escape(comparison(ratio, locale))}</text>`,
    );
    if (mobile)
      lines.push(
        `<text class="meta" x="2" y="${y + 26}">${surface.files.toLocaleString("en-US")}</text>`,
      );
    for (const [index, variant] of [baseline, vize].entries()) {
      const labelY = y + (mobile ? 56 : 30) + index * (mobile ? 62 : 42);
      const barY = labelY + (mobile ? 32 : 12);
      const barWidth = max > 0 ? ((width - 1) * variant.medianMs) / max : 0;
      lines.push(
        `<text class="${index === 0 ? "muted" : ""}" x="2" y="${labelY}">${escape(variant.label)}</text>`,
        `<text x="${width - 2}" y="${labelY + (mobile ? 22 : 0)}" text-anchor="end">${escape(formatMs(variant.medianMs))}</text>`,
        `<rect class="${index === 0 ? "baseline" : "vize"}" x=".5" y="${barY}" width="${barWidth.toFixed(2)}" height="6"/>`,
      );
    }
    if (index < surfaces.length - 1)
      lines.push(`<path class="rule" d="M0 ${y + step - 28}.5H${width}"/>`);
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
