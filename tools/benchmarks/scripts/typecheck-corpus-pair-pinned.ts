/**
 * Checker counts that do not move with file placement.
 *
 * tsrs and TypeScript 7.1 place files on checkers by node count, so any
 * projection size change reshuffles a multi-checker partition and moves its
 * Symbols, Types and Instantiations by placement alone. Two views hold still:
 * one checker, and several checkers whose placement a seed pins
 * (`TSRS_CHECKER_ASSIGNMENT=random:<seed>`). Generated-code changes are judged
 * on both; default-placement rows stay a reference.
 */
import type { StatEntry } from "./typecheck-corpus-pair-parse.ts";

/** Seeds of the pinned multi-checker runs. */
export const PINNED_SEEDS = [1, 2, 3] as const;
/** Checkers of the pinned multi-checker runs. */
export const PINNED_CHECKERS = 4;

export type PinnedCounts = {
  corpus: string;
  host: string;
  variant: "vize-base" | "vize-head";
  /** `null` for the one-checker run, otherwise its pinned placement seed. */
  seed: number | null;
  checkers: number;
  symbols: number;
  types: number;
  instantiations: number;
};

const count = (stats: StatEntry[], name: string): number => {
  const value = stats.find(([key]) => key === name)?.[1];
  const parsed = Number(value?.replaceAll(",", ""));
  if (!Number.isSafeInteger(parsed)) throw new Error(`no integer ${name} statistic: ${value}`);
  return parsed;
};

export const pinnedCounts = (
  lane: Omit<PinnedCounts, "symbols" | "types" | "instantiations">,
  stats: StatEntry[],
): PinnedCounts => ({
  ...lane,
  symbols: count(stats, "Symbols"),
  types: count(stats, "Types"),
  instantiations: count(stats, "Instantiations"),
});

/** The environment that pins a run's file placement. */
export const pinnedEnv = (seed: number): Record<string, string> => ({
  TSRS_CHECKER_ASSIGNMENT: `random:${seed}`,
});

/** One pinned multi-checker run: its seed, checkers and placement environment. */
export type Pin = { seed: number; checkers: number; env: Record<string, string> };

/** Counts of every corpus, variant and seed at {@link PINNED_CHECKERS} pinned checkers. */
export function pinnedSweep<C extends { id: string }, V extends { id: PinnedCounts["variant"] }>(
  host: string,
  corpora: readonly C[],
  variants: readonly V[],
  run: (corpus: C, variant: V, pin: Pin) => StatEntry[],
): PinnedCounts[] {
  return corpora.flatMap((corpus) =>
    variants.flatMap((variant) =>
      PINNED_SEEDS.map((seed) => {
        const pin = { seed, checkers: PINNED_CHECKERS, env: pinnedEnv(seed) };
        const lane = { corpus: corpus.id, host, variant: variant.id, seed, checkers: pin.checkers };
        const counts = pinnedCounts(lane, run(corpus, variant, pin));
        console.log(
          `${corpus.id}-${host}-${variant.id}: seed ${seed}, ${counts.symbols} symbols, ${counts.types} types, ${counts.instantiations} inst`,
        );
        return counts;
      }),
    ),
  );
}

const signed = (base: number, head: number): string => {
  const delta = head - base;
  return delta === 0 ? "0" : `${delta > 0 ? "+" : "−"}${Math.abs(delta).toLocaleString("en-US")}`;
};

/** Markdown rows: every pinned view, base to head, and whether any count rose. */
export function pinnedCountLines(results: readonly PinnedCounts[]): string[] {
  if (results.length === 0) return [];
  const lines = [
    "### Placement-free counts",
    "",
    `One checker (\`--checkers 1\`) and ${PINNED_CHECKERS} checkers with pinned placement (\`TSRS_CHECKER_ASSIGNMENT=random:<seed>\`). Generated-code changes need every head count here at or below base; default-placement rows above are a reference.`,
    "",
    "| corpus | host | view | Symbols base | Δ | Types base | Δ | Instantiations base | Δ |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];
  const rose: string[] = [];
  for (const base of results.filter((entry) => entry.variant === "vize-base")) {
    const head = results.find(
      (entry) =>
        entry.variant === "vize-head" &&
        entry.corpus === base.corpus &&
        entry.host === base.host &&
        entry.seed === base.seed,
    );
    if (!head) continue;
    const view = base.seed === null ? "1 checker" : `${base.checkers} checkers, seed ${base.seed}`;
    lines.push(
      `| ${base.corpus} | ${base.host} | ${view} | ${base.symbols.toLocaleString("en-US")} | ${signed(base.symbols, head.symbols)} | ${base.types.toLocaleString("en-US")} | ${signed(base.types, head.types)} | ${base.instantiations.toLocaleString("en-US")} | ${signed(base.instantiations, head.instantiations)} |`,
    );
    for (const key of ["symbols", "types", "instantiations"] as const)
      if (head[key] > base[key]) rose.push(`${base.corpus} ${base.host} ${view} ${key}`);
  }
  lines.push("", rose.length ? `Head rises: ${rose.join("; ")}.` : "No head count rises.", "");
  return lines;
}
