import type { ShowcaseLocale } from "./benchmark-showcase-locales.ts";

/** Chart wording in every documentation locale. */
export type ChartText = {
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
      kind === "out-of-memory"
        ? "did not finish: out of memory"
        : kind === "crashed"
          ? "did not finish: crashed"
          : "did not finish: time limit",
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
      kind === "out-of-memory"
        ? "完走せず: メモリ不足"
        : kind === "crashed"
          ? "完走せず: クラッシュ"
          : "完走せず: 時間上限",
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
    unfinished: (kind) =>
      kind === "out-of-memory"
        ? "未完成：内存不足"
        : kind === "crashed"
          ? "未完成：崩溃"
          : "未完成：超出时间上限",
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
      kind === "out-of-memory"
        ? "non terminé : mémoire épuisée"
        : kind === "crashed"
          ? "non terminé : plantage"
          : "non terminé : limite de temps",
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
      kind === "out-of-memory"
        ? "não terminou: sem memória"
        : kind === "crashed"
          ? "não terminou: falhou"
          : "não terminou: limite de tempo",
  },
};
