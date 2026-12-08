import type { BenchmarkSnapshot, MeasuredSurface, PortableSnapshot } from "./benchmark-types.ts";
import type { ShowcaseLocale } from "./benchmark-showcase-locales.ts";
import { diagnosticMismatchNote, mismatchCell } from "./benchmark-comparability.ts";
import { formatMs } from "./compare-tools.mjs";
import { scalingSentence, scalingTitle } from "./benchmark-chart-scaling.ts";
import { table, RESULT_PATH } from "./published-snapshot-render.mjs";
import { SNAPSHOT_LOCALES, surfaceLabel } from "./published-snapshot-locales.mjs";
import { SHOWCASE_LOCALES } from "./benchmark-showcase-locales.ts";
import {
  chartSources,
  docsChart,
  overviewVizeId,
  sameDiagnostics,
  speedRatio,
  TYPECHECK_HERO_ID,
  TYPECHECK_SAME_ENGINE_ID,
  CHART_TEXT,
  typecheckLabel,
  typecheckRows,
  variantOrUnfinished,
  formatTime,
  type ChartVariant,
} from "./benchmark-charts.ts";

const repository = "https://github.com/ubugeeei-prod/vize";
const pathFor = (locale: ShowcaseLocale) => (locale === "en" ? "" : `${locale}/`);
export const showcasePath = (locale: ShowcaseLocale) =>
  `docs/content/${pathFor(locale)}benchmarks.md`;

/** Keep parallel scaling out of the single-thread compiler, lint and format comparison. */
export function showcasePair(surface: MeasuredSurface, portable = false) {
  const single = !portable && ["compile", "large-compile", "lint", "fmt"].includes(surface.id);
  const baseline = variantOrUnfinished(surface, surface.baselineId);
  const vizeId = portable ? surface.vizeMaxId : overviewVizeId(surface);
  const vize = surface.variants.find((row) => row.id === vizeId);
  if (single && (!baseline || !vize))
    throw new Error(`showcase: missing single-thread pair for ${surface.id}`);
  // A ratio needs both rows to report the same diagnostics; other rows' results
  // stay in the type-check table and its note.
  return { baseline, vize, ratio: speedRatio(baseline, vize) };
}

/** Whether the showcased pair of a type-check surface reports different diagnostics. */
export const pairMismatch = (surface: MeasuredSurface, portable = false) => {
  if (!["check", "large-check"].includes(surface.id)) return false;
  const { baseline, vize } = showcasePair(surface, portable);
  return !baseline?.unfinished && !sameDiagnostics(baseline, vize);
};

/** The comparison, as a lower bound when the existing tool did not finish. */
export function comparisonWith(
  ratio: number | null | undefined,
  baseline: ChartVariant | undefined,
  locale: ShowcaseLocale,
): string {
  const text = comparison(ratio, locale);
  return baseline?.unfinished && typeof ratio === "number" ? `> ${text}` : text;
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
        surface.id === "check" && vize?.id === TYPECHECK_HERO_ID
          ? `${surfaceLabel(surface, locale)} (${typecheckLabel(vize)})`
          : surfaceLabel(surface, locale),
        surface.files.toLocaleString("en-US"),
        baseline?.label ?? "—",
        baseline?.unfinished
          ? `${formatTime(baseline)} (${CHART_TEXT[locale].unfinished(baseline.unfinished.kind)})`
          : formatMs(baseline?.medianMs),
        formatMs(vize?.medianMs),
        pairMismatch(surface, portable)
          ? mismatchCell(surface, locale, vize?.id ?? null)
          : comparisonWith(ratio, baseline, locale),
      ];
    }),
  );
}

const checkText = {
  en: {
    columns: [
      "Command / mapper",
      "Setting",
      "Elapsed p50",
      "CPU p50",
      "Peak RSS p50",
      "Diagnostics",
    ],
    scope:
      "The same generated SFCs, strict templates, and planted-error gates apply to every row. Each setting uses its recorded worker policy; widths and --fast are separate rows. CPU includes reaped descendants; RSS is the largest individual process, not total process-tree memory. Each Vize check invocation starts with an empty application cache; OS caches are not flushed.",
  },
  ja: {
    columns: ["コマンド / マッパー", "設定", "経過時間 p50", "CPU p50", "ピーク RSS p50", "診断数"],
    scope:
      "全行で同じ生成 SFC、strictTemplates、埋め込みエラーの検出ゲートを使います。worker 方針は各設定の記録どおりで、worker 数と --fast を別行にしています。CPU は終了した子孫プロセスを含み、RSS は最大の単一プロセスです。プロセスツリーの合計メモリではありません。Vize check は毎回空のアプリケーションキャッシュから開始し、OS キャッシュは flush していません。",
  },
  "zh-CN": {
    columns: ["命令 / 映射器", "配置", "耗时 p50", "CPU p50", "峰值 RSS p50", "诊断数"],
    scope:
      "各行使用相同的生成 SFC、严格模板和植入错误检测。各配置保留其工作线程策略，线程数和 --fast 分行列出。CPU 包含已回收的子进程；RSS 是最大单个进程的峰值，并非进程树总内存。每次 Vize check 使用空应用缓存，不清空 OS 缓存。",
  },
  fr: {
    columns: [
      "Commande / mapper",
      "Configuration",
      "Durée p50",
      "CPU p50",
      "Pic RSS p50",
      "Diagnostics",
    ],
    scope:
      "Chaque ligne utilise les mêmes SFC générés, les templates stricts et les contrôles d’erreurs injectées. Les politiques de workers sont conservées ; les largeurs et --fast occupent des lignes distinctes. Le CPU inclut les descendants terminés ; le RSS est le pic du plus grand processus individuel, pas la mémoire totale de l’arbre. Chaque exécution de Vize check démarre avec un cache applicatif vide ; le cache OS reste intact.",
  },
  "pt-BR": {
    columns: [
      "Comando / mapper",
      "Configuração",
      "Tempo p50",
      "CPU p50",
      "Pico RSS p50",
      "Diagnósticos",
    ],
    scope:
      "Todas as linhas usam os mesmos SFCs gerados, templates estritos e controles de erros inseridos. Cada configuração mantém sua política de workers; larguras e --fast aparecem separadamente. CPU inclui descendentes encerrados; RSS é o pico do maior processo individual, não a memória total da árvore. Cada execução de Vize check inicia com cache da aplicação vazio; o cache do SO permanece aquecido.",
  },
};

const checkAgreement = {
  en: {
    agree: (n: string) =>
      `Every row reports the same ${n} diagnostics with the same exit status, so the timings compare the same checked work.`,
    differ:
      "Diagnostics differ between some rows; a speed ratio is published only between rows that report the same diagnostics.",
  },
  ja: {
    agree: (n: string) =>
      `全行が同じ ${n} 件の診断と同じ終了コードを返すため、同じ検査内容の時間を比較しています。`,
    differ: "一部の行で診断結果が異なります。速度比は診断結果が一致する行同士でのみ掲載します。",
  },
  "zh-CN": {
    agree: (n: string) =>
      `各行报告相同的 ${n} 条诊断和相同的退出状态，因此耗时比较的是相同的检查工作。`,
    differ: "部分行的诊断结果不同；仅在诊断结果相同的行之间公布速度比。",
  },
  fr: {
    agree: (n: string) =>
      `Chaque ligne rapporte les mêmes ${n} diagnostics et le même code de sortie : les durées comparent le même travail de vérification.`,
    differ:
      "Les diagnostics diffèrent entre certaines lignes ; un rapport de vitesse n’est publié qu’entre lignes aux diagnostics identiques.",
  },
  "pt-BR": {
    agree: (n: string) =>
      `Todas as linhas relatam os mesmos ${n} diagnósticos e o mesmo código de saída, então os tempos comparam o mesmo trabalho de verificação.`,
    differ:
      "Os diagnósticos diferem entre algumas linhas; a razão de velocidade é publicada apenas entre linhas com os mesmos diagnósticos.",
  },
} satisfies Record<ShowcaseLocale, { agree: (n: string) => string; differ: string }>;

const heapNote = {
  en: (o: string) =>
    `vue-tsc exhausts Node's default heap on this corpus, so every Node process in the type-check job ran with \`NODE_OPTIONS=${o}\`; native checkers are unaffected.`,
  ja: (o: string) =>
    `このコーパスでは vue-tsc が Node の既定ヒープを使い切るため、型検査ジョブの全 Node プロセスを \`NODE_OPTIONS=${o}\` で実行しています。ネイティブのチェッカーには影響しません。`,
  "zh-CN": (o: string) =>
    `vue-tsc 在此语料上会耗尽 Node 的默认堆，因此类型检查任务中的所有 Node 进程均以 \`NODE_OPTIONS=${o}\` 运行；原生检查器不受影响。`,
  fr: (o: string) =>
    `vue-tsc épuise le tas par défaut de Node sur ce corpus : chaque processus Node du job de vérification des types tourne avec \`NODE_OPTIONS=${o}\` ; les vérificateurs natifs ne sont pas concernés.`,
  "pt-BR": (o: string) =>
    `O vue-tsc esgota o heap padrão do Node neste corpus, então todo processo Node do job de verificação de tipos rodou com \`NODE_OPTIONS=${o}\`; verificadores nativos não são afetados.`,
} satisfies Record<ShowcaseLocale, (options: string) => string>;

/** The raised Node heap, when the type-check job needed one. */
export function typecheckHeapNote(data: BenchmarkSnapshot, locale: ShowcaseLocale): string {
  const options = (data.settings as { typecheckNodeOptions?: string | null }).typecheckNodeOptions;
  return options ? heapNote[locale](options) : "";
}

/** The agreement sentence for the checker rows a page shows. */
export function checkAgreementText(data: BenchmarkSnapshot, locale: ShowcaseLocale): string {
  const rows = typecheckRows(data).filter((row) => !row.unfinished);
  const first = rows[0];
  return first && rows.every((row) => sameDiagnostics(row, first))
    ? checkAgreement[locale].agree(String(first.correctness?.diagnosticCount ?? 0))
    : checkAgreement[locale].differ;
}

function typecheckTable(data: BenchmarkSnapshot, locale: ShowcaseLocale): string[] {
  const surface = data.surfaces.find((row) => row.id === "check");
  if (!surface) return [];
  const text = checkText[locale];
  const shown = (id: string) =>
    id === "vue-tsc" || id.startsWith("vize-check-") || id.includes("-mapper");
  const unfinished = (
    (surface as { rejectedVariants?: Array<{ id: string }> }).rejectedVariants ?? []
  )
    .filter((row) => shown(row.id))
    .map((row) => variantOrUnfinished(surface, row.id))
    .filter((row): row is ChartVariant => row?.unfinished != null);
  const rows: ChartVariant[] = [...surface.variants.filter((row) => shown(row.id)), ...unfinished];
  return [
    `## ${surfaceLabel(surface, locale)} · ${surface.files.toLocaleString("en-US")} SFC`,
    "",
    [text.scope, checkAgreementText(data, locale), typecheckHeapNote(data, locale)]
      .filter(Boolean)
      .join(["ja", "zh-CN"].includes(locale) ? "" : " "),
    "",
    ...(data.typecheckScaling
      ? [docsChart("typecheck-scaling", locale, scalingTitle(locale)), ""]
      : []),
    docsChart(
      "typecheck",
      locale,
      CHART_TEXT[locale].typecheck(surface.files.toLocaleString("en-US")),
    ),
    "",
    table(
      text.columns,
      rows.map((row) => [
        row.label.replace(/^tsc \+ /u, "tsgo + "),
        row.setting ?? "default",
        formatTime(row),
        row.unfinished ? "—" : formatMs(row.cpuMedianMs),
        typeof row.rssMedianKb === "number" ? `${(row.rssMedianKb / 1024).toFixed(0)} MiB` : "—",
        row.unfinished
          ? CHART_TEXT[locale].unfinished(row.unfinished.kind)
          : String(row.correctness?.diagnosticCount ?? "—"),
      ]),
    ),
    "",
    [
      ["tsgo", data.versions.typescriptMapperHost],
      ["tsrs", data.versions.tsrs],
      ["@vue/content-mapper", data.versions.vueContentMapper],
      ["Vize check backend", data.versions.tsgo],
      ["Vue", data.versions.vue],
    ]
      .map(([name, version]) => name + ": `" + version + "`")
      .join(" · ") + ".",
    "",
    `[${SHOWCASE_LOCALES[locale].versions}](https://github.com/ubugeeei-prod/vize/tree/${data.commit.sha}/tools/benchmarks) · [${SHOWCASE_LOCALES[locale].evidence}](./architecture/performance-blacksmith.md)`,
    "",
  ];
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
    docsChart("overview", locale, CHART_TEXT[locale].overview),
    "",
    measuredTable(data, locale),
    "",
    ...(data.surfaces.some((surface) => surface.id.startsWith("vite-dev-"))
      ? [docsChart("vite-dev", locale, CHART_TEXT[locale].devNote), ""]
      : []),
    ...data.surfaces
      .filter((surface) => pairMismatch(surface))
      .flatMap((surface) => [diagnosticMismatchNote(surface, locale), ""]),
    t.ratio,
    "",
    SNAPSHOT_LOCALES[locale].note,
    "",
    `[${t.evidence}](./architecture/performance-blacksmith.md)`,
    "",
  ];
  lines.push(...typecheckTable(data, locale));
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
  for (const [path, source] of chartSources(data)) sources.set(path, source);
  return sources;
}

/** The documented tsrs setup against vue-tsc and the same engine with Vue's mapper. */
export function typecheckHighlight(data: BenchmarkSnapshot) {
  const rows = typecheckRows(data);
  const hero = rows.find((row) => row.id === TYPECHECK_HERO_ID);
  if (!hero) return null;
  return {
    hero,
    vueTsc: rows.find((row) => row.id === "vue-tsc"),
    vsVueTsc: speedRatio(
      rows.find((row) => row.id === "vue-tsc"),
      hero,
    ),
    vsSameEngine: speedRatio(
      rows.find((row) => row.id === TYPECHECK_SAME_ENGINE_ID),
      hero,
    ),
  };
}

/** Keep the README's checker matrix on the same snapshot as its tool timings. */
export function updateReadmeTypecheck(readme: string, data: BenchmarkSnapshot): string {
  const surface = data.surfaces.find((row) => row.id === "check");
  if (!surface) return readme;
  const rows = typecheckRows(data);
  const start = "<!-- benchmark:native-checking:start -->";
  const end = "<!-- benchmark:native-checking:end -->";
  if (readme.split(start).length !== 2 || readme.split(end).length !== 2)
    throw new Error("README checker comparison markers must occur once");
  const files = surface.files.toLocaleString("en-US");
  const highlight = typecheckHighlight(data);
  const scaling = scalingSentence(data);
  const vueTsc = highlight?.vueTsc;
  // Plain times, no ratio: the gap depends on the project's size (see the
  // scaling chart), so one size's ratio would overstate it.
  const lead = highlight
    ? `With \`tsrs --fast\`, Vize's Content Mapper checks **${files} generated Vue SFCs** with strict templates in **${formatMs(highlight.hero.medianMs)}**${vueTsc ? `; vue-tsc ${vueTsc.unfinished ? `stopped after ${formatMs(vueTsc.medianMs)} (${CHART_TEXT.en.unfinished(vueTsc.unfinished.kind)})` : `takes ${formatMs(vueTsc.medianMs)}`} on the same SFCs` : ""}.${scaling ? ` ${scaling} The gap depends on the project's size; [the scaling chart](https://vizejs.dev/benchmarks) shows how each checker grows.` : ""} Median of ${data.settings.runs} measured runs on ${data.runner.label}, recorded ${data.generatedAt.slice(0, 10)}:`
    : `Type checking on the same **${files} generated Vue SFCs**, with strict templates. Median of ${data.settings.runs} measured runs on ${data.runner.label}, recorded ${data.generatedAt.slice(0, 10)}:`;
  const summary = [
    lead,
    "",
    table(
      ["Command / mapper", "Elapsed p50", "Diagnostics"],
      rows.map((row) => [
        row.id === TYPECHECK_HERO_ID ? `**${typecheckLabel(row)}**` : typecheckLabel(row),
        row.id === TYPECHECK_HERO_ID ? `**${formatMs(row.medianMs)}**` : formatTime(row),
        row.unfinished
          ? CHART_TEXT.en.unfinished(row.unfinished.kind)
          : String(row.correctness?.diagnosticCount ?? "—"),
      ]),
    ),
    "",
    [
      checkAgreementText(data, "en"),
      "Every row must detect planted script and template errors before timing. Commands retain their recorded worker policies.",
      typecheckHeapNote(data, "en"),
    ]
      .filter(Boolean)
      .join(" "),
    "",
    `[All worker settings, CPU, memory and conditions](https://vizejs.dev/benchmarks) · [Exact source and dependency locks](https://github.com/ubugeeei-prod/vize/tree/${data.commit.sha}/tools/benchmarks) · [Actions](${data.commit.runUrl}).`,
  ].join("\n");
  return readme.replace(
    new RegExp(`${start}[\\s\\S]*?${end}`, "u"),
    `${start}\n\n${summary}\n\n${end}`,
  );
}
