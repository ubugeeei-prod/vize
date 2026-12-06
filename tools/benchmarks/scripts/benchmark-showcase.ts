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
      "The same generated SFCs, strict templates, and planted-error gates apply to every row. Each setting uses its recorded worker policy; widths and --fast are separate rows. Diagnostics differ across mappers, so these timings do not establish a speed ranking. CPU includes reaped descendants; RSS is the largest individual process, not total process-tree memory. Each Vize check invocation starts with an empty application cache; OS caches are not flushed.",
  },
  ja: {
    columns: ["コマンド / マッパー", "設定", "経過時間 p50", "CPU p50", "ピーク RSS p50", "診断数"],
    scope:
      "全行で同じ生成 SFC、strictTemplates、埋め込みエラーの検出ゲートを使います。worker 方針は各設定の記録どおりで、worker 数と --fast を別行にしています。マッパー間で診断が異なるため、時間から速度順位は付けません。CPU は終了した子孫プロセスを含み、RSS は最大の単一プロセスです。プロセスツリーの合計メモリではありません。Vize check は毎回空のアプリケーションキャッシュから開始し、OS キャッシュは flush していません。",
  },
  "zh-CN": {
    columns: ["命令 / 映射器", "配置", "耗时 p50", "CPU p50", "峰值 RSS p50", "诊断数"],
    scope:
      "各行使用相同的生成 SFC、严格模板和植入错误检测。各配置保留其工作线程策略，线程数和 --fast 分行列出。映射器的诊断不同，因此耗时不构成速度排名。CPU 包含已回收的子进程；RSS 是最大单个进程的峰值，并非进程树总内存。每次 Vize check 使用空应用缓存，不清空 OS 缓存。",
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
      "Chaque ligne utilise les mêmes SFC générés, les templates stricts et les contrôles d’erreurs injectées. Les politiques de workers sont conservées ; les largeurs et --fast occupent des lignes distinctes. Les diagnostics diffèrent entre mappers : ces durées ne constituent donc pas un classement. Le CPU inclut les descendants terminés ; le RSS est le pic du plus grand processus individuel, pas la mémoire totale de l’arbre. Chaque exécution de Vize check démarre avec un cache applicatif vide ; le cache OS reste intact.",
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
      "Todas as linhas usam os mesmos SFCs gerados, templates estritos e controles de erros inseridos. Cada configuração mantém sua política de workers; larguras e --fast aparecem separadamente. Os diagnósticos diferem entre mappers, portanto os tempos não estabelecem uma classificação. CPU inclui descendentes encerrados; RSS é o pico do maior processo individual, não a memória total da árvore. Cada execução de Vize check inicia com cache da aplicação vazio; o cache do SO permanece aquecido.",
  },
};

function typecheckTable(data: BenchmarkSnapshot, locale: ShowcaseLocale): string[] {
  const surface = data.surfaces.find((row) => row.id === "check");
  if (!surface) return [];
  const text = checkText[locale];
  const rows = surface.variants.filter(
    (row) => row.id === "vue-tsc" || row.id.startsWith("vize-check-") || row.id.includes("-mapper"),
  );
  return [
    `## ${surfaceLabel(surface, locale)} · ${surface.files.toLocaleString("en-US")} SFC`,
    "",
    text.scope,
    "",
    table(
      text.columns,
      rows.map((row) => [
        row.label.replace(/^tsc \+ /u, "tsgo + "),
        row.setting ?? "default",
        formatMs(row.medianMs),
        formatMs(row.cpuMedianMs),
        typeof row.rssMedianKb === "number" ? `${(row.rssMedianKb / 1024).toFixed(0)} MiB` : "—",
        String(row.correctness?.diagnosticCount ?? "—"),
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
  return sources;
}

/** Keep the README's checker matrix on the same snapshot as its tool timings. */
export function updateReadmeTypecheck(readme: string, data: BenchmarkSnapshot): string {
  const surface = data.surfaces.find((row) => row.id === "check");
  if (!surface) return readme;
  const ids = new Set([
    "vue-tsc",
    "vize-check-max",
    "tsc-vize-mapper",
    "tsrs-vize-mapper",
    "tsrs-vize-mapper-fast",
    "tsc-vue-mapper",
    "tsrs-vue-mapper",
    "tsrs-vue-mapper-fast",
  ]);
  const rows = surface.variants.filter((row) => ids.has(row.id));
  const start = "<!-- benchmark:native-checking:start -->";
  const end = "<!-- benchmark:native-checking:end -->";
  if (readme.split(start).length !== 2 || readme.split(end).length !== 2)
    throw new Error("README checker comparison markers must occur once");
  const summary = [
    `Type checking on the same **${surface.files.toLocaleString("en-US")} generated Vue SFCs**, with strict templates. Median of ${data.settings.runs} measured runs on ${data.runner.label}, recorded ${data.generatedAt.slice(0, 10)}:`,
    "",
    table(
      ["Command / mapper", "Elapsed p50", "Diagnostics"],
      rows.map((row) => [
        row.label.replace(/^tsc \+ /u, "tsgo + "),
        formatMs(row.medianMs),
        String(row.correctness?.diagnosticCount ?? "—"),
      ]),
    ),
    "",
    "Diagnostic sets differ across mappers, so these timings do not establish a speed ranking. Every row must detect planted script and template errors before timing. Commands retain their recorded worker policies.",
    "",
    `[All worker settings, CPU, memory and conditions](https://vizejs.dev/benchmarks) · [Exact source and dependency locks](https://github.com/ubugeeei-prod/vize/tree/${data.commit.sha}/tools/benchmarks) · [Actions](${data.commit.runUrl}).`,
  ].join("\n");
  return readme.replace(
    new RegExp(`${start}[\\s\\S]*?${end}`, "u"),
    `${start}\n\n${summary}\n\n${end}`,
  );
}
