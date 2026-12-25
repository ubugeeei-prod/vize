import type { MeasuredSurface, MeasuredVariant } from "./benchmark-types.ts";
import { formatMs } from "./compare-tools.mjs";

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
