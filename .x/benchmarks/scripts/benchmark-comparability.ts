import type { MeasuredSurface } from "./benchmark-types.ts";

/** A planted-error gate proves work occurred; it does not prove equivalent diagnostics. */
export function diagnosticMismatch(surface: MeasuredSurface): boolean {
  if (!["check", "large-check"].includes(surface.id)) return false;
  const results = surface.variants.map((variant) => variant.correctness);
  if (results.every((result) => !result)) return false;
  if (results.some((result) => !result)) return true;
  return new Set(results.map((result) => `${result!.status}/${result!.diagnosticCount}`)).size > 1;
}

const labels: Record<string, string> = {
  en: "Diagnostic mismatch; not comparable",
  ja: "診断結果が不一致のため比較不可",
  "zh-CN": "诊断结果不一致，不可比较",
  fr: "Diagnostics différents ; comparaison impossible",
  "pt-BR": "Diagnósticos diferentes; sem comparação",
};
export const mismatchLabel = (locale = "en"): string => labels[locale] ?? labels.en!;

export function mismatchCell(
  surface: MeasuredSurface,
  locale = "en",
  vizeId: string | null = surface.vizeMaxId,
): string {
  const count = (id: string | null) =>
    surface.variants.find((row) => row.id === id)?.correctness?.diagnosticCount ?? "?";
  const units: Record<string, string> = {
    en: "diagnostics",
    ja: "件の診断",
    "zh-CN": "条诊断",
    fr: "diagnostics",
    "pt-BR": "diagnósticos",
  };
  return `${mismatchLabel(locale)} (${count(surface.baselineId)} vs ${count(vizeId)} ${units[locale] ?? units.en})`;
}

export function diagnosticMismatchNote(surface: MeasuredSurface, locale = "en"): string {
  if (!diagnosticMismatch(surface)) return "";
  const counts = surface.variants
    .map(
      (variant) =>
        `${variant.label}: ${variant.correctness?.diagnosticCount ?? "?"} / ${variant.correctness?.status ?? "?"}`,
    )
    .join("; ");
  const note =
    {
      en: "Counts below are diagnostics / exit status. Timings are retained as observations; no speedup or engine ranking is published because these rows checked different diagnostic results, including within the same engine. Passing planted-error tests does not establish equivalent checking.",
      ja: "以下は診断数 / 終了コードです。同じエンジン内でも診断結果が異なるため、時間は観測値として残し、速度比やエンジン内順位は掲載しません。エラー注入テストの成功は同等の検査を保証しません。",
      "zh-CN":
        "以下为诊断数 / 退出状态。同一引擎内的诊断结果也不同，因此仅保留实测时间，不公布加速比或引擎内排名。错误注入测试通过不代表检查等价。",
      fr: "Les valeurs indiquent diagnostics / code de sortie. Les temps sont conservés sans rapport de vitesse ni classement, car les diagnostics diffèrent, même avec le même moteur. Les erreurs injectées ne démontrent pas une vérification équivalente.",
      "pt-BR":
        "Os valores indicam diagnósticos / código de saída. Os tempos são preservados sem razão de velocidade ou classificação, pois os diagnósticos diferem até no mesmo mecanismo. Os testes com erros injetados não demonstram verificação equivalente.",
    }[locale] ?? "";
  return `**${surface.label}: ${mismatchLabel(locale)}.** ${note}\n\n${counts}.`;
}

export const publishedRatio = (surface: MeasuredSurface): number | null | undefined =>
  diagnosticMismatch(surface) ? null : surface.primarySpeedup;
