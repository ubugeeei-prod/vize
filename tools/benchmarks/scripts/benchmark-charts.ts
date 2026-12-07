import type { BenchmarkSnapshot, MeasuredSurface } from "./benchmark-types.ts";
import type { ShowcaseLocale } from "./benchmark-showcase-locales.ts";
import { formatMs } from "./compare-tools.mjs";
import { surfaceLabel } from "./published-snapshot-locales.mjs";
import { SHOWCASE_LOCALES } from "./benchmark-showcase-locales.ts";
import { CHART_TEXT } from "./benchmark-chart-text.ts";
import {
  barLabel,
  escape,
  header,
  Svg,
  textWidth,
  WIDTH,
  type ChartTheme,
} from "./benchmark-chart-svg.ts";

import {
  formatTime,
  ratioText,
  sameDiagnostics,
  speedRatio,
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
 * Benchmark charts in the documentation's editorial palette: ink on paper,
 * Vize as solid slanted bars (the logo's speed lines), the existing tool as an
 * outline. Every number comes from the snapshot; ratios appear only where the
 * showcase tables publish one.
 */

export const CHART_THEMES: ChartTheme[] = ["light", "dark"];
export const CHART_DIR = "docs/public/benchmarks";

/** Same-engine and cross-engine type-check rows, fastest Vize path first. */
export const TYPECHECK_HERO_ID = "tsrs-vize-mapper-fast";
export const TYPECHECK_SAME_ENGINE_ID = "tsrs-vue-mapper-fast";
const TYPECHECK_ROWS = [
  "tsrs-vize-mapper-fast",
  "tsrs-vize-mapper",
  "tsc-vize-mapper",
  "vize-check-max",
  "tsrs-vue-mapper-fast",
  "tsrs-vue-mapper",
  "tsc-vue-mapper",
  "golar-typecheck",
  "verter-tsc",
  "vue-tsc",
];
const TYPECHECK_LABELS: Record<string, string> = {
  "tsrs-vize-mapper-fast": "tsrs --fast + Vize Content Mapper",
  "tsrs-vize-mapper": "tsrs + Vize Content Mapper",
  "tsc-vize-mapper": "tsgo + Vize Content Mapper",
  "vize-check-max": "vize check",
  "tsrs-vue-mapper-fast": "tsrs --fast + @vue/content-mapper",
  "tsrs-vue-mapper": "tsrs + @vue/content-mapper",
  "tsc-vue-mapper": "tsgo + @vue/content-mapper",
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

type BarPair = {
  caption?: string;
  baseline: ChartVariant;
  vize: ChartVariant;
  baselineLabel?: string;
  vizeLabel?: string;
};

type PairRow = BarPair & {
  label: string;
  files: number;
  /** The same workload with each tool in its parallel mode. */
  parallel?: BarPair;
};

/** Two bars scaled to the slower one, with the ratio in the right column. */
function pairBars(
  svg: Svg,
  pair: {
    baseline: ChartVariant;
    vize: ChartVariant;
    vizeLabel?: string;
    baselineLabel?: string;
  },
  locale: ShowcaseLocale,
  left: number,
  top: number,
  barWidth: number,
  right: number,
  t: (typeof SHOWCASE_LOCALES)[ShowcaseLocale],
): number {
  const ratio = speedRatio(pair.baseline, pair.vize);
  const scale = Math.max(pair.baseline.medianMs, pair.vize.medianMs);
  const h = 26;
  const widths = [pair.baseline, pair.vize].map((row) => (barWidth * row.medianMs) / scale);
  svg.bar(left, top, widths[0]!, h, false);
  if (pair.baseline.unfinished) svg.breakMark(left + widths[0]! - 120, top, h);
  barLabel(
    svg,
    left,
    top,
    widths[0]!,
    h,
    pair.baseline.unfinished
      ? `${pair.baselineLabel ?? pair.baseline.label} · ${CHART_TEXT[locale].unfinished(pair.baseline.unfinished.kind)}`
      : (pair.baselineLabel ?? pair.baseline.label),
    formatTime(pair.baseline),
    false,
    false,
  );
  svg.bar(left, top + h + 8, widths[1]!, h, true);
  barLabel(
    svg,
    left,
    top + h + 8,
    widths[1]!,
    h,
    pair.vizeLabel ?? pair.vize.label,
    formatMs(pair.vize.medianMs),
    true,
    true,
  );
  if (ratio != null) {
    const faster = ratio >= 1;
    svg.text(right, top + 34, ratioText(ratio, pair.baseline), {
      size: faster ? (pair.baseline.unfinished ? 34 : 40) : 26,
      weight: faster ? 800 : 600,
      anchor: "end",
      spacing: -1.2,
      fill: faster ? svg.c.ink : svg.c.muted,
    });
    svg.text(right, top + 56, faster ? t.faster : t.slower, {
      size: 14,
      anchor: "end",
      fill: svg.c.muted,
    });
  } else {
    svg.text(right, top + 34, "—", { size: 26, anchor: "end", fill: svg.c.muted });
    svg.text(right, top + 56, t.unavailable, { size: 13, anchor: "end", fill: svg.c.muted });
  }
  return top + 2 * h + 8;
}

function pairChart(
  data: BenchmarkSnapshot,
  rows: PairRow[],
  locale: ShowcaseLocale,
  theme: ChartTheme,
  title: string,
  note: string,
): string {
  const svg = new Svg(theme);
  const t = SHOWCASE_LOCALES[locale];
  let y = header(svg, data, title, note);
  const left = 28;
  const right = WIDTH - 28;
  const ratioColumn = 132;
  const barWidth = right - left - ratioColumn;
  for (const row of rows) {
    y += 40;
    let labelSize = 20;
    while (labelSize > 14 && textWidth(row.label, labelSize, false, true) > barWidth)
      labelSize -= 1;
    if (row.files > 0)
      svg.pair(
        left,
        y,
        row.label,
        `${row.files.toLocaleString("en-US")} ${CHART_TEXT[locale].files}`,
        {
          size: labelSize,
          secondSize: 14,
          weight: 700,
          secondMono: false,
          spacing: -0.3,
        },
      );
    else svg.text(left, y, row.label, { size: labelSize, weight: 700, spacing: -0.3 });
    y += 14;
    for (const pair of [
      { caption: row.caption, baseline: row.baseline, vize: row.vize, vizeLabel: row.vizeLabel },
      ...(row.parallel ? [row.parallel] : []),
    ]) {
      if (pair.caption) {
        y += 4;
        svg.text(left, y + 10, pair.caption, { size: 13, mono: true, fill: svg.c.muted });
        y += 20;
      }
      y = pairBars(svg, pair, locale, left, y, barWidth, right, t) + 10;
    }
    y += 12;
    svg.rule(left, y, right, y);
  }
  return svg.render(y + 28, title, note);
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

/** The Vize side each overview row compares; type checks use the documented tsrs setup. */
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
export function parallelPair(surface: MeasuredSurface, locale: ShowcaseLocale): BarPair | null {
  if (!["compile", "lint", "fmt"].includes(surface.id)) return null;
  const vize = surface.variants.find((row) => row.id === surface.vizeMaxId);
  const workers = surface.variants.find((row) => row.id.endsWith("-workers"));
  const baseline = workers ?? surface.variants.find((row) => row.id === surface.baselineId);
  if (!vize || !baseline || vize.id === surface.vizeSingleId) return null;
  return {
    baseline,
    vize,
    baselineLabel: workers ? undefined : `${baseline.label} (${CHART_TEXT[locale].noParallel})`,
  };
}

export function overviewChart(
  data: BenchmarkSnapshot,
  locale: ShowcaseLocale,
  theme: ChartTheme,
): string {
  const text = CHART_TEXT[locale];
  const rows = OVERVIEW_SURFACES.flatMap((id) => {
    const row = surfacePair(data, id, overviewVizeId, locale);
    const surface = data.surfaces.find((entry) => entry.id === id);
    if (!row || !surface) return [];
    const parallel = parallelPair(surface, locale);
    return [
      parallel
        ? {
            ...row,
            caption: text.oneThread,
            parallel: { ...parallel, caption: text.allCores(data.runner.cpuCount) },
          }
        : row,
    ];
  });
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

function niceStep(max: number): number {
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * power).find((step) => step >= raw)!;
}

export function typecheckRows(data: BenchmarkSnapshot): ChartVariant[] {
  const surface = data.surfaces.find((row) => row.id === "check");
  if (!surface) return [];
  return TYPECHECK_ROWS.map((id) => variantOrUnfinished(surface, id)).filter(
    (row): row is ChartVariant => row != null && Number.isFinite(row.medianMs),
  );
}

/** One shared time axis: the documented tsrs setup against every other checker. */
export function typecheckChart(
  data: BenchmarkSnapshot,
  locale: ShowcaseLocale,
  theme: ChartTheme,
): string | null {
  const surface = data.surfaces.find((row) => row.id === "check");
  const rows = typecheckRows(data);
  const hero = rows.find((row) => row.id === TYPECHECK_HERO_ID);
  if (!surface || !hero) return null;
  const text = CHART_TEXT[locale];
  const svg = new Svg(theme);
  const finished = rows.filter((row) => !row.unfinished);
  const agree = finished.every((row) => sameDiagnostics(row, hero));
  const note = agree
    ? text.typecheckNote(String(hero.correctness?.diagnosticCount ?? 0))
    : text.typecheckMismatch;
  const title = text.typecheck(surface.files.toLocaleString("en-US"));
  let y = header(svg, data, title, note);
  const left = 28;
  const right = WIDTH - 28;

  // Callout: the documented setup and its two fair comparisons.
  const versus = (id: string, label: string) => {
    const baseline = rows.find((row) => row.id === id);
    const ratio = speedRatio(baseline, hero);
    return ratio == null
      ? []
      : [
          [
            ratioText(ratio, baseline),
            baseline?.unfinished
              ? `${label} (${text.unfinished(baseline.unfinished.kind)})`
              : label,
          ] as const,
        ];
  };
  const callouts = [
    ...versus("vue-tsc", text.vsVueTsc),
    ...versus(TYPECHECK_SAME_ENGINE_ID, text.vsSameEngine),
  ];
  y += 38;
  svg.text(left, y, typecheckLabel(hero), { size: 19, weight: 700, spacing: -0.2 });
  svg.text(right, y, formatMs(hero.medianMs), { size: 19, mono: true, anchor: "end" });
  for (const [ratio, label] of callouts) {
    y += 54;
    svg.pair(left, y, ratio, label, {
      size: 46,
      secondSize: 16,
      weight: 800,
      secondMono: false,
      spacing: -1.6,
    });
  }
  y += 26;
  svg.rule(left, y, right, y);

  // Unfinished lanes run off the axis; the finished ones set its scale.
  const max = Math.max(...finished.map((row) => row.medianMs));
  const step = niceStep(max / 1000) * 1000;
  const axisMax = Math.ceil(max / step) * step;
  const plotLeft = left;
  const plotWidth = right - left;
  const scale = (ms: number) => (plotWidth * ms) / axisMax;
  const top = y + 18;
  const rowHeight = 46;
  const bottom = top + rows.length * rowHeight;
  for (let tick = 0; tick <= axisMax + 1e-6; tick += step) {
    const x = plotLeft + scale(tick);
    svg.rule(x, top - 6, x, bottom, tick > 0);
    svg.text(x, bottom + 20, `${+(tick / 1000).toFixed(2)}`, {
      size: 12,
      mono: true,
      anchor: tick === 0 ? "start" : tick >= axisMax ? "end" : "middle",
      fill: svg.c.muted,
    });
  }
  svg.text(right, bottom + 40, text.axis, { size: 12, anchor: "end", fill: svg.c.muted });
  rows.forEach((row, index) => {
    const barTop = top + index * rowHeight + 8;
    const vize = isVizeRow(row.id);
    const bold = row.id === TYPECHECK_HERO_ID;
    const height = bold ? 30 : 24;
    const width = row.unfinished ? plotWidth : Math.min(scale(row.medianMs), plotWidth);
    svg.bar(plotLeft, barTop, width, height, vize);
    if (row.unfinished) svg.breakMark(plotLeft + width - 150, barTop, height);
    const diagnostics =
      agree || row.correctness == null ? "" : ` · ${row.correctness.diagnosticCount} diag.`;
    barLabel(
      svg,
      plotLeft,
      barTop,
      width,
      height,
      row.unfinished
        ? `${typecheckLabel(row)} · ${text.unfinished(row.unfinished.kind)}`
        : typecheckLabel(row),
      formatTime(row) + diagnostics,
      vize,
      bold,
    );
  });
  return svg.render(bottom + 60, title, note);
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
