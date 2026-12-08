import type { ShowcaseLocale } from "./benchmark-showcase-locales.ts";
import type { BenchmarkSnapshot, MeasuredSurface } from "./benchmark-types.ts";
import {
  type ChartVariant,
  sameDiagnostics,
  variantOrUnfinished,
} from "./benchmark-chart-ratios.ts";
import { type ChartTheme, Svg, WIDTH, header, textWidth } from "./benchmark-chart-svg.ts";

/**
 * How each type checker's time grows with the project: total time and time
 * per SFC over the same generated corpus at every measured size. Both axes
 * are logarithmic, so equal slopes mean equal growth and the vertical gap
 * between two lines is their ratio at that size.
 */

type ScalingText = {
  title: string;
  note: string;
  mismatch: string;
  total: string;
  perSfc: string;
  sfcs: string;
};

const SCALING_TEXT: Record<ShowcaseLocale, ScalingText> = {
  en: {
    title: "Type check · project size",
    note: "Same corpus at every size, every row with the same diagnostics. Log scales.",
    mismatch: "Hollow points report different diagnostics from tsrs --fast + Vize mapper.",
    total: "Total time",
    perSfc: "Time per SFC",
    sfcs: "SFCs in the project",
  },
  ja: {
    title: "型検査 · プロジェクト規模",
    note: "各規模で同じコーパス、全行の診断が一致。両軸とも対数です。",
    mismatch: "白抜きの点は tsrs --fast + Vize mapper と診断結果が異なります。",
    total: "合計時間",
    perSfc: "SFC あたりの時間",
    sfcs: "プロジェクトの SFC 数",
  },
  "zh-CN": {
    title: "类型检查 · 项目规模",
    note: "各规模使用同一语料，每行诊断一致。对数坐标。",
    mismatch: "空心点的诊断结果与 tsrs --fast + Vize mapper 不同。",
    total: "总耗时",
    perSfc: "每个 SFC 的耗时",
    sfcs: "项目中的 SFC 数",
  },
  fr: {
    title: "Vérification des types · taille du projet",
    note: "Même corpus à chaque taille, mêmes diagnostics sur chaque ligne. Échelles log.",
    mismatch: "Les points creux diffèrent en diagnostics de tsrs --fast + Vize mapper.",
    total: "Temps total",
    perSfc: "Temps par SFC",
    sfcs: "SFC dans le projet",
  },
  "pt-BR": {
    title: "Verificação de tipos · tamanho do projeto",
    note: "Mesmo corpus em cada tamanho, mesmos diagnósticos em cada linha. Escalas log.",
    mismatch: "Pontos vazados têm diagnósticos diferentes de tsrs --fast + Vize mapper.",
    total: "Tempo total",
    perSfc: "Tempo por SFC",
    sfcs: "SFCs no projeto",
  },
};

/** The lines drawn, Vize setups first; the full table keeps every other lane. */
export const scalingTitle = (locale: ShowcaseLocale) => SCALING_TEXT[locale].title;

const SCALING_LINES: Array<{ id: string; label: string; vize: boolean; hero?: boolean }> = [
  { id: "tsrs-vize-mapper-fast", label: "tsrs --fast + Vize mapper", vize: true, hero: true },
  { id: "tsc-vize-mapper", label: "tsgo + Vize mapper", vize: true },
  { id: "vize-check-max", label: "vize check", vize: true },
  { id: "tsrs-vue-mapper-fast", label: "tsrs --fast + Vue mapper", vize: false },
  { id: "golar-typecheck", label: "Golar", vize: false },
  { id: "verter-tsc", label: "verter", vize: false },
  { id: "vue-tsc", label: "vue-tsc", vize: false },
];
const HERO = SCALING_LINES[0]!.id;

type Series = {
  line: (typeof SCALING_LINES)[number];
  points: Array<{ files: number; row: ChartVariant; agrees: boolean }>;
};

export function scalingSeries(data: BenchmarkSnapshot): Series[] {
  const sizes: MeasuredSurface[] = data.typecheckScaling ?? [];
  return SCALING_LINES.map((line) => ({
    line,
    points: sizes.flatMap((surface) => {
      const row = variantOrUnfinished(surface, line.id);
      if (!row || !(row.medianMs > 0)) return [];
      const hero = variantOrUnfinished(surface, HERO);
      return [{ files: surface.files, row, agrees: !row.unfinished && sameDiagnostics(row, hero) }];
    }),
  })).filter((series) => series.points.length >= 2);
}

const K = (n: number) =>
  n >= 1000 ? `${Number.isInteger(n / 1000) ? n / 1000 : (n / 1000).toFixed(1)}k` : String(n);

function decades(min: number, max: number): number[] {
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(min)); e <= Math.ceil(Math.log10(max)); e++) out.push(10 ** e);
  return out;
}

const fmtSeconds = (ms: number) =>
  ms >= 1000
    ? `${ms >= 10_000 ? Math.round(ms / 1000) : (ms / 1000).toFixed(1)} s`
    : `${Math.round(ms)} ms`;
const fmtPerSfc = (ms: number) =>
  ms >= 1 ? `${ms >= 10 ? Math.round(ms) : ms.toFixed(1)} ms` : `${(ms * 1000).toFixed(0)} µs`;
const tickSeconds = (ms: number) => (ms >= 1000 ? `${ms / 1000} s` : `${ms} ms`);
const tickPerSfc = (ms: number) => (ms >= 1 ? `${ms} ms` : `${ms * 1000} µs`);

/** Spread end labels apart vertically while keeping their order. */
function spread(targets: number[], gap: number, top: number, bottom: number): number[] {
  const order = targets.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  const placed = order.map((entry) => entry.y);
  for (let k = 1; k < placed.length; k++) placed[k] = Math.max(placed[k]!, placed[k - 1]! + gap);
  const overflow = placed.at(-1)! - bottom;
  if (overflow > 0) for (let k = 0; k < placed.length; k++) placed[k]! -= overflow;
  for (let k = placed.length - 2; k >= 0; k--)
    placed[k] = Math.min(placed[k]!, placed[k + 1]! - gap);
  placed[0] = Math.max(placed[0]!, top);
  const out: number[] = Array.from({ length: targets.length }, () => 0);
  order.forEach((entry, k) => (out[entry.i] = placed[k]!));
  return out;
}

function panel(
  svg: Svg,
  series: Series[],
  sizes: number[],
  top: number,
  height: number,
  title: string,
  value: (files: number, ms: number) => number,
  tick: (ms: number) => string,
  label: (ms: number) => string,
): number {
  const left = 86;
  const right = WIDTH - 236;
  svg.text(28, top + 22, title, { size: 17, weight: 700 });
  const y0 = top + 44;
  const y1 = y0 + height;
  const values = series.flatMap((s) => s.points.map((p) => value(p.files, p.row.medianMs)));
  const ticks = decades(Math.min(...values), Math.max(...values));
  const [lo, hi] = [Math.log10(ticks[0]!), Math.log10(ticks.at(-1)!)];
  const [xlo, xhi] = [Math.log10(sizes[0]!), Math.log10(sizes.at(-1)!)];
  const x = (files: number) => left + ((Math.log10(files) - xlo) / (xhi - xlo)) * (right - left);
  const y = (v: number) => y1 - ((Math.log10(v) - lo) / (hi - lo)) * (y1 - y0);
  for (const t of ticks) {
    svg.rule(left, y(t), right, y(t), true);
    svg.text(left - 10, y(t) + 4, tick(t), {
      size: 12,
      mono: true,
      anchor: "end",
      fill: svg.c.muted,
    });
  }
  for (const files of sizes) {
    svg.rule(x(files), y0, x(files), y1, true);
    svg.text(x(files), y1 + 20, K(files), {
      size: 12,
      mono: true,
      anchor: "middle",
      fill: svg.c.muted,
    });
  }
  const ink = svg.c.ink;
  const muted = svg.c.muted;
  // Muted lines first, so the Vize lines sit on top where they cross.
  for (const s of [...series].sort((a, b) => Number(a.line.vize) - Number(b.line.vize))) {
    const pts = s.points.map((p) => [x(p.files), y(value(p.files, p.row.medianMs))] as const);
    const d = pts
      .map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`)
      .join("");
    const width = s.line.hero ? 3.5 : s.line.vize ? 2.25 : 1.75;
    svg.parts.push(
      `<path d="${d}" fill="none" stroke="${s.line.vize ? ink : muted}" stroke-width="${width}" stroke-linejoin="round"${s.line.vize ? "" : ' stroke-dasharray="6 4"'}/>`,
    );
    s.points.forEach((p, i) => {
      const [px, py] = pts[i]!;
      const filled = s.line.vize && p.agrees;
      svg.parts.push(
        `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${s.line.hero ? 4.5 : 3.5}" fill="${filled ? ink : p.agrees ? muted : svg.c.paper}" stroke="${s.line.vize ? ink : muted}" stroke-width="1.5"/>`,
      );
    });
  }
  const ends = series.map((s) => {
    const last = s.points.at(-1)!;
    return y(value(last.files, last.row.medianMs));
  });
  const placed = spread(ends, 17, y0 + 4, y1 + 4);
  series.forEach((s, i) => {
    const last = s.points.at(-1)!;
    const ly = placed[i]! + 4.5;
    const name = s.line.label;
    const time = `${last.row.unfinished ? "> " : ""}${label(value(last.files, last.row.medianMs))}`;
    svg.text(right + 14, ly, name, {
      size: 13,
      weight: s.line.hero ? 700 : 400,
      fill: s.line.vize ? ink : muted,
    });
    svg.text(right + 14 + textWidth(name, 13, false, s.line.hero) + 8, ly, time, {
      size: 12,
      mono: true,
      fill: muted,
    });
  });
  return y1 + 20;
}

/** Total time and time per SFC over every measured project size. */
export function typecheckScalingChart(
  data: BenchmarkSnapshot,
  locale: ShowcaseLocale,
  theme: ChartTheme,
): string | null {
  const series = scalingSeries(data);
  if (!series.some((s) => s.line.id === HERO)) return null;
  const text = SCALING_TEXT[locale];
  const sizes = [...new Set(series.flatMap((s) => s.points.map((p) => p.files)))].sort(
    (a, b) => a - b,
  );
  const agree = series.every((s) => s.points.every((p) => p.agrees));
  const svg = new Svg(theme);
  let y = header(svg, data, text.title, agree ? text.note : text.mismatch);
  y = panel(svg, series, sizes, y + 6, 230, text.total, (_f, ms) => ms, tickSeconds, fmtSeconds);
  y = panel(
    svg,
    series,
    sizes,
    y + 14,
    190,
    text.perSfc,
    (files, ms) => ms / files,
    tickPerSfc,
    fmtPerSfc,
  );
  svg.text(WIDTH - 28, y + 22, text.sfcs, { size: 12, anchor: "end", fill: svg.c.muted });
  const desc = series
    .map(
      (s) =>
        `${s.line.label}: ${s.points.map((p) => `${p.files} SFCs ${fmtSeconds(p.row.medianMs)}`).join(", ")}`,
    )
    .join("; ");
  return svg.render(y + 40, text.title, desc);
}

/**
 * The type check's smallest and largest sizes as plain times, for prose: the
 * ratio between two lines depends on the project's size, so no single one.
 */
export function scalingSentence(data: BenchmarkSnapshot): string | null {
  const series = scalingSeries(data);
  const hero = series.find((s) => s.line.id === HERO);
  const vueTsc = series.find((s) => s.line.id === "vue-tsc");
  if (!hero || !vueTsc) return null;
  const ends = [hero.points[0]!, hero.points.at(-1)!].map((point) => ({
    point,
    vue: vueTsc.points.find((other) => other.files === point.files),
  }));
  if (ends.some(({ point, vue }) => !vue || !point.agrees || !(vue.agrees || vue.row.unfinished)))
    return null;
  const time = (row: ChartVariant) => `${row.unfinished ? "> " : ""}${fmtSeconds(row.medianMs)}`;
  const [small, large] = ends as Array<{
    point: Series["points"][number];
    vue: Series["points"][number];
  }>;
  return `Type check with \`tsrs --fast\` + Vize Content Mapper: ${time(small!.point.row)} at ${small!.point.files.toLocaleString("en-US")} SFCs and ${time(large!.point.row)} at ${large!.point.files.toLocaleString("en-US")}; vue-tsc takes ${time(small!.vue.row)} and ${time(large!.vue.row)} on the same projects.`;
}
