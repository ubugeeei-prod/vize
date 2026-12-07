import type { BenchmarkSnapshot, MeasuredSurface, MeasuredVariant } from "./benchmark-types.ts";
import type { ShowcaseLocale } from "./benchmark-showcase-locales.ts";
import { formatMs } from "./compare-tools.mjs";
import { surfaceLabel } from "./published-snapshot-locales.mjs";
import { SHOWCASE_LOCALES } from "./benchmark-showcase-locales.ts";

/**
 * Benchmark charts in the documentation's editorial palette: ink on paper,
 * Vize as solid slanted bars (the logo's speed lines), the existing tool as an
 * outline. Every number comes from the snapshot; ratios appear only where the
 * showcase tables publish one.
 */

export type ChartTheme = "light" | "dark";
export const CHART_THEMES: ChartTheme[] = ["light", "dark"];
export const CHART_DIR = "docs/public/benchmarks";

const PALETTE = {
  light: { paper: "#e2ded2", alt: "#d8d4ca", ink: "#121212", muted: "#5a5750", rule: "#c6c2b6" },
  dark: { paper: "#141414", alt: "#1f1f1f", ink: "#e8e4dc", muted: "#9a978f", rule: "#34332f" },
};

const SANS =
  "'Helvetica Neue',Helvetica,Arial,'Noto Sans CJK JP','Hiragino Kaku Gothic ProN','Yu Gothic',system-ui,sans-serif";
const MONO = "'JetBrains Mono',ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,monospace";
const WIDTH = 720;
const SLANT = 9;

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

type ChartText = {
  overview: string;
  overviewNote: string;
  typecheck: (files: string) => string;
  typecheckNote: (diagnostics: string) => string;
  typecheckMismatch: string;
  axis: string;
  vsVueTsc: string;
  vsSameEngine: string;
  dev: (files: string) => string;
  devNote: string;
  files: string;
  oneThread: string;
  allCores: (cores: number) => string;
  noParallel: string;
  unfinished: (kind: string) => string;
};

export const CHART_TEXT: Record<ShowcaseLocale, ChartText> = {
  en: {
    overview: "Vize vs. existing tools",
    overviewNote: "Shorter is faster. Each pair of bars is scaled to its slower tool.",
    typecheck: (files) => `Type check · ${files} SFCs`,
    typecheckNote: (d) =>
      `Same SFCs and strict templates; every row reports ${d} diagnostics. One time axis.`,
    typecheckMismatch: "Diagnostics differ between rows; times only, no ratio.",
    axis: "seconds",
    vsVueTsc: "faster than vue-tsc",
    vsSameEngine: "faster than the same tsrs --fast with @vue/content-mapper",
    dev: (files) => `Vite dev server · ${files} components`,
    devNote: "Every measured step, including slower ones. Each row is scaled to its slower tool.",
    files: "files",
    oneThread: "1 thread each",
    allCores: (n) => `All ${n} cores, each tool’s parallel mode`,
    noParallel: "no parallel mode",
    unfinished: (kind) =>
      kind === "out-of-memory" ? "did not finish: out of memory" : "did not finish: time limit",
  },
  ja: {
    overview: "Vize と既存ツールの比較",
    overviewNote: "短いほど高速です。各ペアは遅い方のツールを基準に表示しています。",
    typecheck: (files) => `型検査 · ${files} SFC`,
    typecheckNote: (d) =>
      `同じ SFC・strictTemplates で、全行の診断は ${d} 件で一致。時間軸は共通です。`,
    typecheckMismatch: "行によって診断結果が異なるため、時間のみを示し比率は出しません。",
    axis: "秒",
    vsVueTsc: "vue-tsc より高速",
    vsSameEngine: "同じ tsrs --fast + @vue/content-mapper より高速",
    dev: (files) => `Vite 開発サーバー · ${files} コンポーネント`,
    devNote:
      "Vize が遅い工程も含め、計測した全工程です。各行は遅い方のツールを基準に表示しています。",
    files: "ファイル",
    oneThread: "両方 1 スレッド",
    allCores: (n) => `全 ${n} コア（各ツールの並列モード）`,
    noParallel: "並列モードなし",
    unfinished: (kind) =>
      kind === "out-of-memory" ? "完走せず: メモリ不足" : "完走せず: 時間上限",
  },
  "zh-CN": {
    overview: "Vize 与现有工具对比",
    overviewNote: "越短越快。每组条形以较慢的工具为基准。",
    typecheck: (files) => `类型检查 · ${files} 个 SFC`,
    typecheckNote: (d) => `相同的 SFC 与严格模板；每行均报告 ${d} 条诊断。共用时间轴。`,
    typecheckMismatch: "各行诊断结果不同，仅显示耗时，不给出倍数。",
    axis: "秒",
    vsVueTsc: "快于 vue-tsc",
    vsSameEngine: "快于同一 tsrs --fast + @vue/content-mapper",
    dev: (files) => `Vite 开发服务器 · ${files} 个组件`,
    devNote: "包括较慢步骤在内的全部实测步骤。每行以较慢的工具为基准。",
    files: "个文件",
    oneThread: "均为单线程",
    allCores: (n) => `全部 ${n} 核（各工具的并行模式）`,
    noParallel: "无并行模式",
    unfinished: (kind) => (kind === "out-of-memory" ? "未完成：内存不足" : "未完成：超出时间上限"),
  },
  fr: {
    overview: "Vize face aux outils existants",
    overviewNote:
      "Plus court = plus rapide. Chaque paire est mise à l’échelle de l’outil le plus lent.",
    typecheck: (files) => `Vérification des types · ${files} SFC`,
    typecheckNote: (d) =>
      `Mêmes SFC et templates stricts ; chaque ligne rapporte ${d} diagnostics. Un seul axe de temps.`,
    typecheckMismatch: "Les diagnostics diffèrent : durées seules, sans rapport.",
    axis: "secondes",
    vsVueTsc: "plus rapide que vue-tsc",
    vsSameEngine: "plus rapide que le même tsrs --fast avec @vue/content-mapper",
    dev: (files) => `Serveur de dev Vite · ${files} composants`,
    devNote:
      "Toutes les étapes mesurées, y compris les plus lentes. Chaque ligne est mise à l’échelle de l’outil le plus lent.",
    files: "fichiers",
    oneThread: "1 thread chacun",
    allCores: (n) => `${n} cœurs, mode parallèle de chaque outil`,
    noParallel: "pas de mode parallèle",
    unfinished: (kind) =>
      kind === "out-of-memory" ? "non terminé : mémoire épuisée" : "non terminé : limite de temps",
  },
  "pt-BR": {
    overview: "Vize vs. ferramentas atuais",
    overviewNote: "Menor é mais rápido. Cada par usa a ferramenta mais lenta como escala.",
    typecheck: (files) => `Verificação de tipos · ${files} SFCs`,
    typecheckNote: (d) =>
      `Mesmos SFCs e templates estritos; todas as linhas relatam ${d} diagnósticos. Um só eixo de tempo.`,
    typecheckMismatch: "Os diagnósticos diferem: apenas tempos, sem razão.",
    axis: "segundos",
    vsVueTsc: "mais rápido que o vue-tsc",
    vsSameEngine: "mais rápido que o mesmo tsrs --fast com @vue/content-mapper",
    dev: (files) => `Servidor de dev do Vite · ${files} componentes`,
    devNote:
      "Todas as etapas medidas, incluindo as mais lentas. Cada linha usa a ferramenta mais lenta como escala.",
    files: "arquivos",
    oneThread: "1 thread cada",
    allCores: (n) => `Todos os ${n} núcleos, modo paralelo de cada ferramenta`,
    noParallel: "sem modo paralelo",
    unfinished: (kind) =>
      kind === "out-of-memory" ? "não terminou: sem memória" : "não terminou: limite de tempo",
  },
};

/** A checker that ran out of memory or time: it ran `medianMs` without finishing. */
export type Unfinished = { kind: string; elapsedMs: number; limitMs: number };
export type ChartVariant = MeasuredVariant & { unfinished?: Unfinished };

/** A measured row, or the record of a lane that did not finish the corpus. */
export function variantOrUnfinished(
  surface: MeasuredSurface,
  id: string | null,
): ChartVariant | undefined {
  const measured = surface.variants.find((row) => row.id === id);
  if (measured) return measured;
  const rejected = (
    surface as {
      rejectedVariants?: Array<{ id: string; label: string; didNotFinish?: Unfinished }>;
    }
  ).rejectedVariants?.find((row) => row.id === id && row.didNotFinish);
  return rejected
    ? {
        id: rejected.id,
        label: rejected.label,
        medianMs: rejected.didNotFinish!.elapsedMs,
        runs: [],
        unfinished: rejected.didNotFinish,
      }
    : undefined;
}

/** "> 9m 30s"-style: an unfinished lane only bounds its time from below. */
export const formatTime = (row: ChartVariant) =>
  row.unfinished
    ? `> ${row.medianMs >= 60_000 ? `${(row.medianMs / 60_000).toFixed(1)} min` : formatMs(row.medianMs)}`
    : formatMs(row.medianMs);

/** Rows check the same work only when their diagnostic results agree. */
export function sameDiagnostics(a?: ChartVariant, b?: ChartVariant): boolean {
  if (!a || !b) return false;
  if (a.unfinished || b.unfinished) return false;
  if (!a.correctness && !b.correctness) return true;
  return (
    a.correctness?.status === b.correctness?.status &&
    a.correctness?.diagnosticCount === b.correctness?.diagnosticCount
  );
}

/**
 * Baseline time over Vize time. When the baseline did not finish, its elapsed
 * time bounds the ratio from below (see `ratioText`); Vize must have finished.
 */
export function speedRatio(baseline?: ChartVariant, vize?: ChartVariant): number | null {
  if (!baseline || !vize || vize.unfinished) return null;
  if (!baseline.unfinished && !sameDiagnostics(baseline, vize)) return null;
  const [b, v] = [baseline.medianMs, vize.medianMs];
  return Number.isFinite(b) && Number.isFinite(v) && b > 0 && v > 0 ? b / v : null;
}

export const ratioText = (ratio: number, baseline?: ChartVariant) =>
  `${baseline?.unfinished ? ">" : ""}${formatRatio(ratio)}`;

export function formatRatio(ratio: number): string {
  const value = ratio >= 1 ? ratio : 1 / ratio;
  if (value >= 100) return `${Math.round(value)}×`;
  const fixed = value.toFixed(1);
  return `${fixed === "1.0" ? value.toFixed(2) : fixed}×`;
}

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Approximate advance width; only used to keep labels inside or beside bars. */
export function textWidth(text: string, size: number, mono = false, bold = false): number {
  let em = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (code >= 0x2e80) em += 1;
    else if (mono) em += 0.6;
    else if (/[A-Z@%]/.test(char)) em += 0.66;
    else if (/[ijlft.,:;'|!()-]/.test(char)) em += 0.27;
    else if (char === " ") em += 0.28;
    else if (/[mw]/.test(char)) em += 0.8;
    else em += 0.52;
  }
  return em * size * (bold ? 1.06 : 1);
}

class Svg {
  readonly parts: string[] = [];
  readonly theme: ChartTheme;
  constructor(theme: ChartTheme) {
    this.theme = theme;
  }
  get c() {
    return PALETTE[this.theme];
  }
  text(
    x: number,
    y: number,
    value: string,
    {
      size = 15,
      weight = 400,
      fill = this.c.ink,
      anchor = "start",
      mono = false,
      spacing = 0,
    }: {
      size?: number;
      weight?: number;
      fill?: string;
      anchor?: "start" | "end" | "middle";
      mono?: boolean;
      spacing?: number;
    } = {},
  ) {
    const attrs = [
      `x="${x.toFixed(1)}"`,
      `y="${y.toFixed(1)}"`,
      `font-family="${mono ? MONO : SANS}"`,
      `font-size="${size}"`,
      weight === 400 ? "" : `font-weight="${weight}"`,
      anchor === "start" ? "" : `text-anchor="${anchor}"`,
      spacing ? `letter-spacing="${spacing}"` : "",
      `fill="${fill}"`,
    ].filter(Boolean);
    this.parts.push(`<text ${attrs.join(" ")}>${escape(value)}</text>`);
  }
  /** Two runs of text laid out by the renderer, so no width estimate separates them. */
  pair(
    x: number,
    y: number,
    first: string,
    second: string,
    {
      size = 14,
      secondSize = size,
      weight = 400,
      secondMono = true,
      spacing = 0,
    }: {
      size?: number;
      secondSize?: number;
      weight?: number;
      secondMono?: boolean;
      spacing?: number;
    } = {},
  ) {
    this.parts.push(
      `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="${SANS}" font-size="${size}" fill="${this.c.ink}">` +
        `<tspan${weight === 400 ? "" : ` font-weight="${weight}"`}${spacing ? ` letter-spacing="${spacing}"` : ""}>${escape(first)}</tspan>` +
        `<tspan dx="${Math.round(size * 0.6)}" font-size="${secondSize}" font-weight="400" letter-spacing="0"${secondMono ? ` font-family="${MONO}"` : ""} fill="${this.c.muted}">${escape(second)}</tspan></text>`,
    );
  }
  /** A bar slanted like the logo's speed lines. */
  bar(x: number, y: number, width: number, height: number, solid: boolean) {
    const w = Math.max(width, SLANT + 3);
    const d = `M${(x + SLANT).toFixed(1)} ${y}H${(x + w).toFixed(1)}L${(x + w - SLANT).toFixed(1)} ${y + height}H${x.toFixed(1)}Z`;
    this.parts.push(
      solid
        ? `<path d="${d}" fill="${this.c.ink}"/>`
        : `<path d="${d}" fill="${this.c.alt}" stroke="${this.c.muted}" stroke-width="1.25"/>`,
    );
  }
  /** An axis break across a bar that runs past the chart. */
  breakMark(x: number, y: number, height: number) {
    for (const offset of [0, 7])
      this.parts.push(
        `<path d="M${(x + offset + SLANT).toFixed(1)} ${y - 3}L${(x + offset).toFixed(1)} ${y + height + 3}" stroke="${this.c.paper}" stroke-width="3"/>`,
      );
  }
  rule(x1: number, y1: number, x2: number, y2: number, dash = false) {
    this.parts.push(
      `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${this.c.rule}" stroke-width="1"${dash ? ' stroke-dasharray="3 4"' : ""}/>`,
    );
  }
  render(height: number, title: string, desc: string) {
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="title desc">`,
      `<title id="title">${escape(title)}</title><desc id="desc">${escape(desc)}</desc>`,
      `<rect width="${WIDTH}" height="${height}" fill="${this.c.paper}"/>`,
      ...this.parts,
      "</svg>",
      "",
    ].join("\n");
  }
}

function header(svg: Svg, data: BenchmarkSnapshot, title: string, note: string): number {
  svg.text(
    28,
    40,
    `${data.runner.label} · ${data.generatedAt.slice(0, 10)} · p50 × ${data.settings.runs}`,
    { size: 13, mono: true, fill: svg.c.muted },
  );
  svg.text(28, 82, title, { size: 30, weight: 700, spacing: -0.6 });
  svg.text(28, 110, note, { size: 15, fill: svg.c.muted });
  svg.rule(28, 132, WIDTH - 28, 132);
  return 132;
}

/** A bar's label sits inside when it fits, otherwise just past the bar's end. */
function barLabel(
  svg: Svg,
  x: number,
  y: number,
  width: number,
  height: number,
  name: string,
  time: string,
  solid: boolean,
  bold: boolean,
) {
  const size = 14;
  const label = `${name}  ${time}`;
  const need = textWidth(label, size, false, bold) * 1.12 + 2 * SLANT + 24;
  const baseline = y + height / 2 + size * 0.36;
  if (width >= need) {
    svg.text(x + SLANT + 8, baseline, name, {
      size,
      weight: bold ? 700 : 400,
      fill: solid ? svg.c.paper : svg.c.ink,
    });
    svg.text(x + width - SLANT - 8, baseline, time, {
      size,
      mono: true,
      anchor: "end",
      fill: solid ? svg.c.paper : svg.c.ink,
    });
  } else {
    svg.pair(x + Math.max(width, SLANT + 3) + 10, baseline, name, time, {
      size,
      weight: bold ? 700 : 400,
    });
  }
}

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
