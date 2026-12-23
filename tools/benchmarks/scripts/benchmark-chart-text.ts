import type { ShowcaseLocale } from "./benchmark-showcase-locales.ts";

/** Chart wording in every documentation locale. */
export type ChartText = {
  overview: string;
  overviewNote: string;
  typecheck: (files: string) => string;
  typecheckNote: (diagnostics: string) => string;
  typecheckMismatch: string;
  typecheckUnfinished: string;
  dev: (files: string) => string;
  devNote: string;
  files: string;
  unfinished: (kind: string) => string;
};

export const CHART_TEXT: Record<ShowcaseLocale, ChartText> = {
  en: {
    overview: "Vize vs. existing tools",
    overviewNote:
      "Time taken; compare bars within a group. Compile, lint and format use one thread each.",
    typecheck: (files) => `Type check · ${files} SFCs`,
    typecheckNote: (d) =>
      `Time taken, shorter is faster. Same files; every tool reports ${d} errors.`,
    typecheckMismatch: "Diagnostics differ between rows; times only, no ratio.",
    typecheckUnfinished: "Some tools did not finish the type check.",
    dev: (files) => `Vite dev server · ${files} components`,
    devNote: "Each step has its own time scale. Compare bars only within the same step.",
    files: "files",
    unfinished: (kind) =>
      kind === "out-of-memory"
        ? "did not finish: out of memory"
        : kind === "crashed"
          ? "did not finish: crashed"
          : "did not finish: time limit",
  },
  ja: {
    overview: "Vize と既存ツールの比較",
    overviewNote:
      "かかった時間です。長さは組の中で比べてください。コンパイル・lint・整形は 1 スレッドです。",
    typecheck: (files) => `型検査 · ${files} SFC`,
    typecheckNote: (d) =>
      `かかった時間です。短いほど高速です。同じファイルで、どのツールもエラーは ${d} 件です。`,
    typecheckMismatch: "行によって診断結果が異なるため、時間のみを示し比率は出しません。",
    typecheckUnfinished: "完走しなかったツールがあります。エラー数は完走したツールのみ表示します。",
    dev: (files) => `Vite 開発サーバー · ${files} コンポーネント`,
    devNote:
      "工程ごとに時間の目盛りが異なります。棒の長さは同じ工程の中だけで比べてください。",
    files: "ファイル",
    unfinished: (kind) =>
      kind === "out-of-memory"
        ? "完走せず: メモリ不足"
        : kind === "crashed"
          ? "完走せず: クラッシュ"
          : "完走せず: 時間上限",
  },
  "zh-CN": {
    overview: "Vize 与现有工具对比",
    overviewNote: "所用时间；请在同一组内比较长度。编译、lint 和格式化均为单线程。",
    typecheck: (files) => `类型检查 · ${files} 个 SFC`,
    typecheckNote: (d) => `所用时间，越短越快。文件相同；各工具均报告 ${d} 个错误。`,
    typecheckMismatch: "各行诊断结果不同，仅显示耗时，不给出倍数。",
    typecheckUnfinished: "部分工具未完成类型检查。",
    dev: (files) => `Vite 开发服务器 · ${files} 个组件`,
    devNote: "每个步骤的时间刻度不同。请仅在同一步骤内比较条形长度。",
    files: "个文件",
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
      "Durée ; comparez les barres d’un même groupe. Compilation, lint et formatage : un thread.",
    typecheck: (files) => `Vérification des types · ${files} SFC`,
    typecheckNote: (d) =>
      `Durée : plus court = plus rapide. Mêmes fichiers ; chaque outil signale ${d} erreur.`,
    typecheckMismatch: "Les diagnostics diffèrent : durées seules, sans rapport.",
    typecheckUnfinished: "Certains outils n’ont pas terminé la vérification des types.",
    dev: (files) => `Serveur de dev Vite · ${files} composants`,
    devNote: "Chaque étape a sa propre échelle de temps. Comparez les barres d’une même étape.",
    files: "fichiers",
    unfinished: (kind) =>
      kind === "out-of-memory"
        ? "non terminé : mémoire épuisée"
        : kind === "crashed"
          ? "non terminé : plantage"
          : "non terminé : limite de temps",
  },
  "pt-BR": {
    overview: "Vize vs. ferramentas atuais",
    overviewNote:
      "Tempo gasto; compare as barras de cada grupo. Compilação, lint e formatação: uma thread.",
    typecheck: (files) => `Verificação de tipos · ${files} SFCs`,
    typecheckNote: (d) =>
      `Tempo gasto: menor é mais rápido. Mesmos arquivos; todas as ferramentas relatam ${d} erros.`,
    typecheckMismatch: "Os diagnósticos diferem: apenas tempos, sem razão.",
    typecheckUnfinished: "Algumas ferramentas não concluíram a verificação de tipos.",
    dev: (files) => `Servidor de dev do Vite · ${files} componentes`,
    devNote: "Cada etapa tem sua escala de tempo. Compare apenas as barras da mesma etapa.",
    files: "arquivos",
    unfinished: (kind) =>
      kind === "out-of-memory"
        ? "não terminou: sem memória"
        : kind === "crashed"
          ? "não terminou: falhou"
          : "não terminou: limite de tempo",
  },
};
