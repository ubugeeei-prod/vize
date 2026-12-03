/** First prospective assignment. These rows are frozen before any product measurement. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SEED = "vize-uncached-normal-wire-20261203-first-plan-v1";
export const FROZEN_ASSIGNMENT_SHA256 =
  "f8b3a2fc149a687c368dbbbfe2ec18e1d1017c6ae6ba001246a02f044ba86cbf";
export const PROJECTS = ["hoppscotch", "primevue-showcase"] as const;
export const COMPARISONS = ["candidate", "AA", "HH"] as const;
export type Project = (typeof PROJECTS)[number];
export type Comparison = (typeof COMPARISONS)[number];
export type Side = "denominator" | "numerator";
export type Image = "base" | "head";

export interface SessionRow {
  id: string;
  globalOrdinal: number;
  projectOrdinal: number;
  project: Project;
  chunk: number;
  positionInChunk: number;
  pairId: string;
  comparison: Comparison;
  pairOrder: "denominator-first" | "numerator-first";
  side: Side;
  image: Image;
  instance: "B" | "H" | "B0" | "B1" | "H0" | "H1";
  auditMs: 600000;
  cleanupMs: 24000;
  requestPolicy: "unchanged-registry-and-original-call-site";
}

const digest = (value: string): string => createHash("sha256").update(value).digest("hex");
function ranked<T extends string | number>(values: readonly T[], label: string): T[] {
  return [...values].sort((left, right) => {
    const a = digest(`${SEED}\n${label}\n${left}`),
      b = digest(`${SEED}\n${label}\n${right}`);
    return a < b
      ? -1
      : a > b
        ? 1
        : String(left) < String(right)
          ? -1
          : String(left) > String(right)
            ? 1
            : 0;
  });
}
function role(comparison: Comparison, side: Side): Pick<SessionRow, "image" | "instance"> {
  switch (comparison) {
    case "candidate":
      return side === "denominator"
        ? { image: "base", instance: "B" }
        : { image: "head", instance: "H" };
    case "AA":
      return { image: "base", instance: side === "denominator" ? "B0" : "B1" };
    case "HH":
      return { image: "head", instance: side === "denominator" ? "H0" : "H1" };
  }
}

export function makeSchedule(): SessionRow[] {
  const rows: SessionRow[] = [];
  const chunks = Array.from({ length: 12 }, (_, index) => index + 1);
  const permutations: readonly (readonly Comparison[])[] = [
    ["candidate", "AA", "HH"],
    ["candidate", "HH", "AA"],
    ["AA", "candidate", "HH"],
    ["AA", "HH", "candidate"],
    ["HH", "candidate", "AA"],
    ["HH", "AA", "candidate"],
  ];
  for (const project of PROJECTS) {
    const permutationIndices = ranked(
      Array.from({ length: 12 }, (_, index) => index),
      `${project}/comparison-periods`,
    );
    const order = chunks.map((_, index) => permutations[permutationIndices[index]! % 6]!);
    const denominatorFirst = new Map<Comparison, Set<number>>();
    for (const comparison of COMPARISONS) {
      const selected = new Set<number>();
      for (let period = 0; period < 3; period += 1) {
        const candidates = chunks.filter((chunk) => order[chunk - 1]?.[period] === comparison);
        assert.equal(candidates.length, 4);
        for (const chunk of ranked(
          candidates,
          `${project}/${comparison}/${period}/pair-order`,
        ).slice(0, 2))
          selected.add(chunk);
      }
      denominatorFirst.set(comparison, selected);
    }
    let projectOrdinal = 0;
    for (const chunk of chunks) {
      let positionInChunk = 0;
      for (const comparison of order[chunk - 1]!) {
        const first = denominatorFirst.get(comparison)?.has(chunk) === true;
        const sides: readonly Side[] = first
          ? ["denominator", "numerator"]
          : ["numerator", "denominator"];
        const pairId = `${project}/chunk-${String(chunk).padStart(2, "0")}/${comparison}`;
        for (const side of sides) {
          projectOrdinal += 1;
          positionInChunk += 1;
          rows.push({
            id: `${pairId}/${side}`,
            globalOrdinal: rows.length + 1,
            projectOrdinal,
            project,
            chunk,
            positionInChunk,
            pairId,
            comparison,
            pairOrder: first ? "denominator-first" : "numerator-first",
            side,
            ...role(comparison, side),
            auditMs: 600000,
            cleanupMs: 24000,
            requestPolicy: "unchanged-registry-and-original-call-site",
          });
        }
      }
    }
  }
  validateSchedule(rows);
  return rows;
}

export function validateSchedule(rows: readonly SessionRow[]): void {
  assert.equal(rows.length, 144);
  assert.equal(new Set(rows.map((row) => row.id)).size, 144);
  for (const [index, row] of rows.entries()) {
    assert.equal(row.globalOrdinal, index + 1);
    assert(PROJECTS.includes(row.project) && COMPARISONS.includes(row.comparison));
    assert(Number.isInteger(row.chunk) && row.chunk >= 1 && row.chunk <= 12);
    assert.equal(
      row.pairId,
      `${row.project}/chunk-${String(row.chunk).padStart(2, "0")}/${row.comparison}`,
    );
    assert.equal(row.id, `${row.pairId}/${row.side}`);
    assert.equal(row.auditMs, 600000);
    assert.equal(row.cleanupMs, 24000);
    assert.equal(row.requestPolicy, "unchanged-registry-and-original-call-site");
  }
  for (const project of PROJECTS) {
    const selected = rows.filter((row) => row.project === project);
    assert.equal(selected.length, 72);
    for (const [index, row] of selected.entries()) assert.equal(row.projectOrdinal, index + 1);
    for (let chunk = 1; chunk <= 12; chunk += 1) {
      const group = selected.filter((row) => row.chunk === chunk);
      assert.equal(group.length, 6);
      for (const [index, row] of group.entries()) assert.equal(row.positionInChunk, index + 1);
      for (const comparison of COMPARISONS) {
        const pair = group.filter((row) => row.comparison === comparison);
        assert.equal(pair.length, 2);
        assert.equal(pair[0]!.positionInChunk % 2, 1, "each comparison starts an adjacent pair");
        assert.equal(pair[1]!.positionInChunk, pair[0]!.positionInChunk + 1);
        assert.deepEqual(
          new Set(pair.map((row) => row.side)),
          new Set(["denominator", "numerator"]),
        );
        assert.equal(pair[0]?.pairId, pair[1]?.pairId);
        assert.equal(pair[0]?.pairOrder, pair[1]?.pairOrder);
        assert.equal(
          pair[0]?.side,
          pair[0]?.pairOrder === "denominator-first" ? "denominator" : "numerator",
        );
        assert.equal(pair[0]?.auditMs, 600000);
        assert.equal(pair[1]?.cleanupMs, 24000);
        for (const row of pair)
          assert.deepEqual(role(comparison, row.side), {
            image: row.image,
            instance: row.instance,
          });
      }
    }
    for (const comparison of COMPARISONS) {
      const pairs = selected.filter(
        (row) => row.comparison === comparison && row.positionInChunk % 2 === 1,
      );
      assert.equal(pairs.length, 12);
      assert.equal(pairs.filter((row) => row.pairOrder === "denominator-first").length, 6);
      assert.equal(pairs.filter((row) => row.pairOrder === "numerator-first").length, 6);
      for (const position of [1, 3, 5]) {
        const period = pairs.filter((row) => row.positionInChunk === position);
        assert.equal(period.length, 4);
        assert.equal(period.filter((row) => row.pairOrder === "denominator-first").length, 2);
        assert.equal(period.filter((row) => row.pairOrder === "numerator-first").length, 2);
      }
    }
    const permutations = new Map<string, number>();
    for (let chunk = 1; chunk <= 12; chunk += 1) {
      const key = selected
        .filter((row) => row.chunk === chunk && row.positionInChunk % 2 === 1)
        .map((row) => row.comparison)
        .join("/");
      permutations.set(key, (permutations.get(key) ?? 0) + 1);
    }
    assert.equal(permutations.size, 6);
    for (const count of permutations.values()) assert.equal(count, 2);
  }
}

/** Execution/readers consume the first literal file, never regenerate an assignment after data. */
export function readFrozenSchedule(): readonly SessionRow[] {
  const bytes = readFileSync(new URL("./assignment.json", import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), FROZEN_ASSIGNMENT_SHA256);
  const value: unknown = JSON.parse(bytes.toString("utf8"));
  assert(value !== null && typeof value === "object" && "rows" in value && "seed" in value);
  assert.equal(value.seed, SEED);
  assert(Array.isArray(value.rows));
  // The entire byte sequence was matched to the preregistered first assignment above.
  const rows = value.rows as SessionRow[];
  validateSchedule(rows);
  return Object.freeze(rows.map((row) => Object.freeze(row)));
}

if (
  process.argv[1] &&
  realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))
) {
  const [command, destination] = process.argv.slice(2);
  assert.equal(command, "--write-first-assignment");
  assert(destination);
  writeFileSync(
    destination,
    JSON.stringify(
      {
        schema: "vize.uncached-normal-wire.assignment.v1",
        seed: SEED,
        firstProspectiveRegistration: true,
        rows: makeSchedule(),
      },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
}
