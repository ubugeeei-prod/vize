import type { BenchmarkSnapshot, MeasuredSurface } from "./benchmark-types.ts";
import type { ShowcaseLocale } from "./benchmark-showcase-locales.ts";
import { surfaceLabel } from "./published-snapshot-locales.mjs";
import { SHOWCASE_LOCALES } from "./benchmark-showcase-locales.ts";
import { CHART_TEXT } from "./benchmark-chart-text.ts";
import { escape, footer, header, ROW_HEIGHT, Svg, type ChartTheme } from "./benchmark-chart-svg.ts";

import {
  formatTime,
  sameDiagnostics,
  variantOrUnfinished,
  type ChartVariant,
} from "./benchmark-chart-ratios.ts";

export { CHART_TEXT } from "./benchmark-chart-text.ts";
export {
  formatRatio,
  formatTime,
  ratioText,
  sameDiagnostics,
  speedRatio,
  variantOrUnfinished,
  type ChartVariant,
  type Unfinished,
} from "./benchmark-chart-ratios.ts";
export type { ChartTheme } from "./benchmark-chart-svg.ts";

/**
 * Benchmark charts: times only, from zero, taken from the snapshot. Ratios stay
 * in the tables, next to the conditions they depend on.
 */

export const CHART_THEMES: ChartTheme[] = ["light", "dark"];
export const CHART_DIR = "docs/public/benchmarks";

/** The Vize row that the overview compares with vue-tsc. */
export const TYPECHECK_HERO_ID = "tsc-vize-mapper";
const TYPECHECK_ROWS = [
  "tsc-vize-mapper",
  "bun-vize-mapper",
  "tsrs-vize-mapper",
  "tsrs-vize-mapper-fast",
  "vize-check-max",
  "tsc-vue-mapper",
  "bun-vue-mapper",
  "tsrs-vue-mapper",
  "tsrs-vue-mapper-fast",
  "golar-typecheck",
  "verter-tsc",
  "vue-tsc",
];
const TYPECHECK_LABELS: Record<string, string> = {
  "tsrs-vize-mapper-fast": "tsrs --fast + Vize mapper",
  "tsrs-vize-mapper": "tsrs + Vize mapper",
  "tsc-vize-mapper": "tsc 7 + Vize mapper",
  "bun-vize-mapper": "bun check + Vize mapper",
  "bun-vue-mapper": "bun check + Vue mapper",
  "vize-check-max": "vize check",
  "tsrs-vue-mapper-fast": "tsrs --fast + Vue mapper",
  "tsrs-vue-mapper": "tsrs + Vue mapper",
  "tsc-vue-mapper": "tsc 7 + Vue mapper",
  "golar-typecheck": "Golar",
  "verter-tsc": "verter",
  "vue-tsc": "vue-tsc",
};
export const typecheckLabel = (row: { id: string; label: string }) =>
  TYPECHECK_LABELS[row.id] ?? row.label;
const isVizeRow = (id: string) => id.startsWith("vize-") || id.includes("vize-mapper");

export const OVERVIEW_SURFACES = ["compile", "lint", "fmt", "check", "vite", "nuxt"];
export const DEV_SURFACES = [
  "vite-dev-start",
  "vite-dev-load-client",
  "vite-dev-load-ssr",
  "vite-dev-edit-hook",
  "vite-dev-edit",
  "vite-dev-type-edit-hook",
  "vite-dev-type-edit",
];

type PairRow = {
  label: string;
  files: number;
  baseline: ChartVariant;
  vize: ChartVariant;
  vizeLabel?: string;
};
type BarPair = Pick<PairRow, "baseline" | "vize">;

const timeText = (row: ChartVariant, locale: ShowcaseLocale) =>
  row.unfinished
    ? `${formatTime(row)} · ${CHART_TEXT[locale].unfinished(row.unfinished.kind)}`
    : formatTime(row);

/** One group per workload; both bars share a scale that ends at the slower tool. */
function pairChart(
  data: BenchmarkSnapshot,
  rows: PairRow[],
  locale: ShowcaseLocale,
  theme: ChartTheme,
  title: string,
  note: string,
): string {
  const svg = new Svg(theme);
  let y = header(svg, title, note);
  for (const row of rows) {
    y += 26;
    svg.text(
      0,
      y,
      row.label,
      { size: 14, weight: 600 },
      row.files > 0
        ? `${row.files.toLocaleString("en-US")} ${CHART_TEXT[locale].files}`
        : undefined,
    );
    y += 6;
    const longest = Math.max(row.baseline.medianMs, row.vize.medianMs);
    for (const [variant, name] of [
      [row.baseline, row.baseline.label],
      [row.vize, row.vizeLabel ?? row.vize.label],
    ] as const) {
      svg.row(
        y,
        name.replace(" native loop", ""),
        timeText(variant, locale),
        variant.medianMs / longest,
        variant === row.vize,
      );
      y += ROW_HEIGHT;
    }
  }
  return svg.render(footer(svg, data, y), title, note);
}

function surfacePair(
  data: BenchmarkSnapshot,
  id: string,
  vizeId: (surface: MeasuredSurface) => string | null,
  locale: ShowcaseLocale,
): PairRow | null {
  const surface = data.surfaces.find((row) => row.id === id);
  if (!surface) return null;
  const baseline = variantOrUnfinished(surface, surface.baselineId);
  const vize = surface.variants.find((row) => row.id === vizeId(surface));
  if (!baseline || !vize) return null;
  return {
    label: surfaceLabel(surface, locale),
    files: surface.files,
    baseline,
    vize,
    vizeLabel: id === "check" ? typecheckLabel(vize) : undefined,
  };
}

/** The Vize side each overview row compares; type checks use TypeScript's own `tsc`. */
export function overviewVizeId(surface: MeasuredSurface): string | null {
  if (surface.id === "check")
    return surface.variants.some((row) => row.id === TYPECHECK_HERO_ID)
      ? TYPECHECK_HERO_ID
      : surface.vizeMaxId;
  return ["compile", "large-compile", "lint", "fmt"].includes(surface.id)
    ? surface.vizeSingleId
    : surface.vizeMaxId;
}

/** Each tool's parallel configuration of a single-thread headline workload. */
export function parallelPair(surface: MeasuredSurface): BarPair | null {
  if (!["compile", "lint", "fmt"].includes(surface.id)) return null;
  const vize = surface.variants.find((row) => row.id === surface.vizeMaxId);
  const workers = surface.variants.find((row) => row.id.endsWith("-workers"));
  const baseline = workers ?? surface.variants.find((row) => row.id === surface.baselineId);
  if (!vize || !baseline || vize.id === surface.vizeSingleId) return null;
  return { baseline, vize };
}

export function overviewChart(
  data: BenchmarkSnapshot,
  locale: ShowcaseLocale,
  theme: ChartTheme,
): string {
  const text = CHART_TEXT[locale];
  const rows = OVERVIEW_SURFACES.map((id) => surfacePair(data, id, overviewVizeId, locale)).filter(
    (row): row is PairRow => row != null,
  );
  return pairChart(data, rows, locale, theme, text.overview, text.overviewNote);
}

export function devChart(
  data: BenchmarkSnapshot,
  locale: ShowcaseLocale,
  theme: ChartTheme,
): string | null {
  const rows = DEV_SURFACES.map((id) =>
    surfacePair(data, id, (surface) => surface.vizeMaxId, locale),
  ).filter((row): row is PairRow => row != null);
  if (!rows.length) return null;
  const text = CHART_TEXT[locale];
  const components = (data as { input?: { viteDevComponentCount?: number } }).input
    ?.viteDevComponentCount;
  const title = text.dev((components ?? rows[0]!.files).toLocaleString("en-US"));
  return pairChart(
    data,
    rows.map((row) => ({
      ...row,
      label: capitalize(row.label.replace(/^Vite dev\s*[:：]\s*/u, "")),
      files: 0,
    })),
    locale,
    theme,
    title,
    text.devNote,
  );
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

export function typecheckRows(data: BenchmarkSnapshot): ChartVariant[] {
  const surface = data.surfaces.find((row) => row.id === "check");
  if (!surface) return [];
  return TYPECHECK_ROWS.map((id) => variantOrUnfinished(surface, id)).filter(
    (row): row is ChartVariant => row != null && Number.isFinite(row.medianMs),
  );
}

/** Every checker on one scale. `--fast` repeats a host, so only the table lists it. */
export function typecheckChart(
  data: BenchmarkSnapshot,
  locale: ShowcaseLocale,
  theme: ChartTheme,
): string | null {
  const surface = data.surfaces.find((row) => row.id === "check");
  const rows = typecheckRows(data).filter((row) => !row.id.endsWith("-fast"));
  const finished = rows.filter((row) => !row.unfinished);
  const first = finished[0];
  if (!surface || !first) return null;
  const text = CHART_TEXT[locale];
  const agree = rows.every((row) => sameDiagnostics(row, first));
  const note =
    finished.length !== rows.length
      ? text.typecheckUnfinished
      : agree
        ? text.typecheckNote(String(first.correctness?.diagnosticCount ?? 0))
        : text.typecheckMismatch;
  const title = text.typecheck(surface.files.toLocaleString("en-US"));
  const svg = new Svg(theme);
  let y = header(svg, title, note) + 6;
  // An unfinished lane is only a lower bound, so it fills the scale.
  const longest = Math.max(...finished.map((row) => row.medianMs));
  for (const row of rows) {
    const diagnostics =
      agree || row.correctness == null ? "" : ` · ${row.correctness.diagnosticCount} diag.`;
    svg.row(
      y,
      typecheckLabel(row),
      timeText(row, locale) + diagnostics,
      row.unfinished ? 1 : row.medianMs / longest,
      isVizeRow(row.id),
    );
    y += ROW_HEIGHT;
  }
  return svg.render(footer(svg, data, y), title, note);
}

export const chartPath = (name: string, locale: ShowcaseLocale, theme: ChartTheme) =>
  `${CHART_DIR}/${name}-${locale}-${theme}.svg`;

export function chartSources(data: BenchmarkSnapshot): Map<string, string> {
  const sources = new Map<string, string>();
  for (const locale of Object.keys(SHOWCASE_LOCALES) as ShowcaseLocale[])
    for (const theme of CHART_THEMES) {
      sources.set(chartPath("overview", locale, theme), overviewChart(data, locale, theme));
      const typecheck = typecheckChart(data, locale, theme);
      if (typecheck) sources.set(chartPath("typecheck", locale, theme), typecheck);
      const dev = devChart(data, locale, theme);
      if (dev) sources.set(chartPath("vite-dev", locale, theme), dev);
    }
  return sources;
}

/** Light and dark images; the docs theme shows the one matching its colour scheme. */
export function docsChart(name: string, locale: ShowcaseLocale, alt: string): string {
  const src = (theme: ChartTheme) => chartPath(name, locale, theme).replace(/^docs\/public/u, "");
  return [
    '<p class="benchmark-chart">',
    `<img class="benchmark-chart-light" src="${src("light")}" alt="${escape(alt)}" width="720">`,
    `<img class="benchmark-chart-dark" src="${src("dark")}" alt="${escape(alt)}" width="720">`,
    "</p>",
  ].join("\n");
}

/** README images follow the reader's GitHub colour scheme. */
export function readmeChart(name: string, alt: string): string {
  const src = (theme: ChartTheme) => `./${chartPath(name, "en", theme)}`;
  return [
    "<picture>",
    `  <source media="(prefers-color-scheme: dark)" srcset="${src("dark")}" />`,
    `  <img src="${src("light")}" alt="${escape(alt)}" width="720" />`,
    "</picture>",
  ].join("\n");
}
