import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";

import {
  collectVizeDiagnostics,
  collectVueTscDiagnostics,
  invalid,
  normalizePath,
} from "./typecheck-divergence-input.ts";
import type { TypecheckDiagnostic } from "./typecheck-divergence-input.ts";

/** Two diagnostics that agree on everything but, possibly, their text. */
export interface DiagnosticPair {
  readonly file: string;
  readonly severity: string;
  readonly line: number;
  readonly column: number;
  readonly code: number;
  readonly vizeMessage: string;
  readonly baselineMessage: string;
}

export interface DocumentedSide {
  readonly code: number;
  readonly message: string;
}

export interface DocumentedDifference {
  readonly file: string;
  readonly severity: string;
  readonly line: number;
  readonly column: number;
  readonly vize: DocumentedSide | null;
  readonly baseline: DocumentedSide | null;
  readonly issue: number;
  readonly reason: string;
}

export interface TypecheckDivergenceSummary {
  readonly vizeDiagnosticCount: number;
  readonly baselineDiagnosticCount: number;
  readonly sharedCount: number;
  readonly messageMismatchCount: number;
  readonly documentedDifferenceCount: number;
  readonly falsePositiveCount: number;
  readonly falseNegativeCount: number;
  readonly falsePositiveRatio: number;
  readonly falseNegativeRatio: number;
  readonly vizeExcludedNonVueCount: number;
  readonly baselineExcludedNonVueCount: number;
  readonly baselineExcludedProjectCount: number;
  readonly baselineExcludedExternalCount: number;
  readonly baselineExcludedSupportVueCount: number;
  readonly baselineGeneratedArtifactCount: number;
  readonly vizeHintCount?: number;
}

export interface TypecheckDivergence {
  readonly schema: string;
  readonly version: number;
  readonly project: string;
  readonly summary: TypecheckDivergenceSummary;
  readonly shared: readonly DiagnosticPair[];
  readonly messageMismatches: readonly DiagnosticPair[];
  readonly falsePositives: readonly TypecheckDiagnostic[];
  readonly falseNegatives: readonly TypecheckDiagnostic[];
  readonly documentedDifferences: readonly DocumentedDifference[];
  readonly baselineGeneratedArtifacts: readonly TypecheckDiagnostic[];
  readonly sha256: string;
}

/**
 * `documentedDifferences` is the reviewed ledger of expected vize-versus-vue-tsc
 * differences (tests/_fixtures/compat-documented-differences.json). An entry can
 * cancel exactly one false positive, one false negative, one false positive
 * paired with one false negative at the same span, or one message mismatch at
 * that span. Present tool sides must match the ledger byte for byte after
 * whitespace normalization. A divergence that shifts position falls straight
 * back into the false-positive/false-negative buckets.
 *
 * Two diagnostics that agree on (file, severity, line, column, code) are only
 * `shared` when their messages are also identical after whitespace
 * normalization; otherwise they land in `messageMismatches`, so a divergence
 * that lives purely in the text is visible to the ratchet instead of being
 * scored as a match (#3447). The comparison is deliberately byte-for-byte and
 * carries no display-normalization rules: every one of the 47 shared pairs the
 * per-PR probes produce already matches exactly, so there is no observed
 * checker-rendering artifact to excuse, and inventing a rule for an unobserved
 * one would loosen the gate on speculation. A rendering difference that does
 * show up surfaces in the bucket with both texts, and is then either recorded
 * in the ledger with a written reason or fixed.
 */
export function compareTypecheckDiagnostics({
  projectId,
  cwd,
  vizeReport,
  vueTscOutput,
  documentedDifferences = [],
}: {
  readonly projectId: unknown;
  readonly cwd: unknown;
  readonly vizeReport: unknown;
  readonly vueTscOutput: unknown;
  readonly documentedDifferences?: unknown;
}): TypecheckDivergence {
  if (typeof projectId !== "string" || projectId.length === 0) invalid("project id is required");
  if (typeof cwd !== "string" || !isAbsolute(cwd)) invalid("cwd must be absolute");
  const expectedDifferences = selectDocumentedDifferences(documentedDifferences, projectId, cwd);
  const vizeInput = collectVizeDiagnostics(vizeReport, cwd);
  const comparableVueFiles = comparableVueFileSet(vizeReport, cwd);
  const baselineInput = collectVueTscDiagnostics(vueTscOutput, cwd, { comparableVueFiles });
  const vize = vizeInput.diagnostics;
  const baselineGeneratedArtifacts = baselineInput.diagnostics
    .filter((diagnostic) => isSyntheticTemplateValueDiagnostic(cwd, diagnostic))
    .sort(compareRecords);
  const baseline = baselineInput.diagnostics.filter(
    (diagnostic) => !baselineGeneratedArtifacts.includes(diagnostic),
  );
  const vizeGroups = groupByIdentity(vize);
  const baselineGroups = groupByIdentity(baseline);
  const identities = [...new Set([...vizeGroups.keys(), ...baselineGroups.keys()])].sort(byteOrder);
  const shared: DiagnosticPair[] = [];
  const messageMismatches: DiagnosticPair[] = [];
  const falsePositives: TypecheckDiagnostic[] = [];
  const falseNegatives: TypecheckDiagnostic[] = [];

  for (const identity of identities) {
    const candidates = vizeGroups.get(identity) ?? [];
    const expected = baselineGroups.get(identity) ?? [];
    const commonCount = Math.min(candidates.length, expected.length);
    for (let index = 0; index < commonCount; index += 1) {
      const candidate = candidates[index];
      const pair = {
        file: candidate.file,
        severity: candidate.severity,
        line: candidate.line,
        column: candidate.column,
        code: candidate.code,
        vizeMessage: candidate.message,
        baselineMessage: expected[index].message,
      };
      if (pair.vizeMessage === pair.baselineMessage) shared.push(pair);
      else messageMismatches.push(pair);
    }
    falsePositives.push(...candidates.slice(commonCount));
    falseNegatives.push(...expected.slice(commonCount));
  }

  shared.sort(compareShared);
  messageMismatches.sort(compareShared);
  falsePositives.sort(compareRecords);
  falseNegatives.sort(compareRecords);
  const documented = pairDocumentedDifferences(
    expectedDifferences,
    falsePositives,
    falseNegatives,
    messageMismatches,
  );
  const classified = {
    shared,
    messageMismatches,
    falsePositives,
    falseNegatives,
    documentedDifferences: documented,
    baselineGeneratedArtifacts,
  };
  const vizeHintCount = vize.filter((diagnostic) => diagnostic.severity === "hint").length;
  const summary = {
    vizeDiagnosticCount: vize.length,
    baselineDiagnosticCount: baseline.length,
    sharedCount: shared.length,
    messageMismatchCount: messageMismatches.length,
    documentedDifferenceCount: documented.length,
    falsePositiveCount: falsePositives.length,
    falseNegativeCount: falseNegatives.length,
    falsePositiveRatio: ratio(falsePositives.length, vize.length),
    falseNegativeRatio: ratio(falseNegatives.length, baseline.length),
    vizeExcludedNonVueCount: vizeInput.excludedNonVueCount,
    baselineExcludedNonVueCount: baselineInput.excludedNonVueCount,
    baselineExcludedProjectCount: baselineInput.excludedProjectCount,
    baselineExcludedExternalCount: baselineInput.excludedExternalCount,
    baselineExcludedSupportVueCount: baselineInput.excludedSupportVueCount,
    baselineGeneratedArtifactCount: baselineGeneratedArtifacts.length,
    ...(vizeHintCount > 0 ? { vizeHintCount } : {}),
  };
  return {
    schema: "vize.fixtureTypecheckDivergence",
    version: 5,
    project: projectId,
    summary,
    ...classified,
    sha256: createHash("sha256")
      .update(JSON.stringify({ summary, ...classified }))
      .digest("hex"),
  };
}

function isSyntheticTemplateValueDiagnostic(cwd: string, diagnostic: TypecheckDiagnostic): boolean {
  if (
    diagnostic.code !== 2339 ||
    !diagnostic.message.startsWith("Property 'value' does not exist on type '")
  ) {
    return false;
  }
  let source: string;
  try {
    source = readFileSync(`${cwd}/${diagnostic.file}`, "utf8");
  } catch {
    return false;
  }
  const lines = source.split("\n");
  const rawLine = lines[diagnostic.line - 1];
  if (rawLine == null) return false;
  const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
  const column = utf16ColumnToIndex(line, diagnostic.column);
  if (column == null) return false;
  const tail = line.slice(column);
  const token = /^[$A-Z_a-z][$\w]*/u.exec(tail)?.[0];
  if (token == null || token === "value") return false;
  const authoredTail = tail.slice(token.length).trimStart();
  if (authoredTail.startsWith(".value") || authoredTail.startsWith("?.value")) return false;
  const lineStart = lines
    .slice(0, diagnostic.line - 1)
    .reduce((length, previous) => length + previous.length + 1, 0);
  const offset = lineStart + column;
  const openStart = source.indexOf("<template");
  if (openStart < 0) return false;
  const openEnd = source.indexOf(">", openStart);
  const closeStart = source.lastIndexOf("</template>");
  return openEnd >= 0 && openEnd < offset && closeStart > offset;
}

function utf16ColumnToIndex(line: string, column: number): number | null {
  const target = column - 1;
  if (!Number.isSafeInteger(target) || target < 0) return null;
  let units = 0;
  let index = 0;
  for (const character of line) {
    if (units === target) return index;
    units += character.length;
    index += character.length;
    if (units > target) return null;
  }
  return units === target ? line.length : null;
}

function comparableVueFileSet(report: unknown, cwd: string): Set<string> {
  const vizeReport = report as { readonly files?: unknown; readonly fileCount?: unknown };
  const files: unknown[] = Array.isArray(vizeReport.files) ? vizeReport.files : [];
  const count = Number.isSafeInteger(vizeReport.fileCount)
    ? (vizeReport.fileCount as number)
    : files.length;
  return new Set(
    files
      .slice(0, count)
      .map((entry, index) =>
        normalizePath(
          (entry as { file?: unknown } | null | undefined)?.file,
          cwd,
          `Vize files[${index}].file`,
        ),
      )
      .filter((file) => file.endsWith(".vue")),
  );
}
function selectDocumentedDifferences(
  values: unknown,
  projectId: string,
  cwd: string,
): DocumentedDifference[] {
  if (!Array.isArray(values)) invalid("documented differences must be an array");
  const entries: unknown[] = values;
  const selected: DocumentedDifference[] = [];
  const identities = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    const label = `documented difference ${index}`;
    if (entry == null || typeof entry !== "object") invalid(`${label} must be an object`);
    const value = entry as Readonly<Record<string, unknown>>;
    if (typeof value.project !== "string" || value.project.length === 0) {
      invalid(`${label} must name a project`);
    }
    const file = normalizePath(value.file, cwd, `${label}.file`);
    if (!file.endsWith(".vue")) invalid(`${label} must reference a .vue file`);
    if (value.severity !== "error" && value.severity !== "warning" && value.severity !== "hint") {
      invalid(`${label}.severity must be error, warning, or hint`);
    }
    const severity = value.severity;
    const line = positiveInteger(value.line, `${label}.line`);
    const column = positiveInteger(value.column, `${label}.column`);
    const vize = optionalDocumentedSide(value.vize, `${label}.vize`);
    const baseline = optionalDocumentedSide(value.baseline, `${label}.baseline`);
    if (vize == null && baseline == null) invalid(`${label} must record at least one tool side`);
    if (
      vize != null &&
      baseline != null &&
      vize.code === baseline.code &&
      vize.message === baseline.message
    ) {
      invalid(`${label} must record a difference between the two tools`);
    }
    const issue = value.issue;
    if (typeof issue !== "number" || !Number.isSafeInteger(issue) || issue < 1) {
      invalid(`${label}.issue must be the tracking issue number`);
    }
    // A ledger entry suppresses a real divergence, so it has to carry a written
    // rationale a reviewer can check rather than a placeholder.
    const reason = typeof value.reason === "string" ? value.reason.replace(/\s+/g, " ").trim() : "";
    if (reason.length < 40) invalid(`${label}.reason must explain why the difference is expected`);
    const identity = [value.project, file, severity, line, column].join("\0");
    if (identities.has(identity)) invalid(`${label} duplicates an earlier documented difference`);
    identities.add(identity);
    if (value.project !== projectId) continue;
    selected.push({ file, severity, line, column, vize, baseline, issue, reason });
  }
  return selected.sort(compareDocumented);
}

function pairDocumentedDifferences(
  expected: readonly DocumentedDifference[],
  falsePositives: TypecheckDiagnostic[],
  falseNegatives: TypecheckDiagnostic[],
  messageMismatches: DiagnosticPair[],
): DocumentedDifference[] {
  const paired: DocumentedDifference[] = [];
  for (const difference of expected) {
    // A reviewed difference either splits across the two one-sided buckets
    // (the tools disagree on the code, so neither diagnostic has a partner) or
    // sits in the message-mismatch bucket (they agree on the code and differ
    // only in wording). Exactly one of the two shapes may cancel it.
    if (difference.vize != null && difference.baseline != null) {
      const positiveIndex = findDocumented(falsePositives, difference, difference.vize);
      const negativeIndex = findDocumented(falseNegatives, difference, difference.baseline);
      if (positiveIndex >= 0 && negativeIndex >= 0) {
        falsePositives.splice(positiveIndex, 1);
        falseNegatives.splice(negativeIndex, 1);
        paired.push(difference);
        continue;
      }
      const mismatchIndex = findDocumentedMismatch(messageMismatches, difference);
      if (mismatchIndex < 0) continue;
      messageMismatches.splice(mismatchIndex, 1);
      paired.push(difference);
      continue;
    }
    if (difference.vize != null) {
      const positiveIndex = findDocumented(falsePositives, difference, difference.vize);
      if (positiveIndex < 0) continue;
      falsePositives.splice(positiveIndex, 1);
      paired.push(difference);
      continue;
    }
    // The ledger reader requires at least one side, so this is the baseline one.
    const negativeIndex = findDocumented(falseNegatives, difference, difference.baseline!);
    if (negativeIndex < 0) continue;
    falseNegatives.splice(negativeIndex, 1);
    paired.push(difference);
  }
  return paired;
}

function findDocumented(
  records: readonly TypecheckDiagnostic[],
  difference: DocumentedDifference,
  side: DocumentedSide,
): number {
  return records.findIndex(
    (candidate) =>
      candidate.file === difference.file &&
      candidate.severity === difference.severity &&
      candidate.line === difference.line &&
      candidate.column === difference.column &&
      candidate.code === side.code &&
      candidate.message === side.message,
  );
}

function findDocumentedMismatch(
  records: readonly DiagnosticPair[],
  difference: DocumentedDifference,
): number {
  const { vize, baseline } = difference;
  if (vize == null || baseline == null) return -1;
  return records.findIndex(
    (candidate) =>
      candidate.file === difference.file &&
      candidate.severity === difference.severity &&
      candidate.line === difference.line &&
      candidate.column === difference.column &&
      candidate.code === vize.code &&
      candidate.code === baseline.code &&
      candidate.vizeMessage === vize.message &&
      candidate.baselineMessage === baseline.message,
  );
}

function optionalDocumentedSide(value: unknown, label: string): DocumentedSide | null {
  if (value == null) return null;
  return documentedSide(value, label);
}

function documentedSide(side: unknown, label: string): DocumentedSide {
  if (side == null || typeof side !== "object") invalid(`${label} must be an object`);
  const value = side as Readonly<Record<string, unknown>>;
  const code = positiveInteger(value.code, `${label}.code`);
  if (typeof value.message !== "string") invalid(`${label}.message must be a string`);
  const message = value.message.replace(/\s+/g, " ").trim();
  if (message.length === 0) invalid(`${label}.message must be non-empty`);
  return { code, message };
}

function positiveInteger(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    invalid(`${label} must be a positive safe integer`);
  return value;
}
function groupByIdentity(
  records: readonly TypecheckDiagnostic[],
): Map<string, TypecheckDiagnostic[]> {
  const groups = new Map<string, TypecheckDiagnostic[]>();
  for (const value of records) {
    const identity = [value.file, value.severity, value.line, value.column, value.code].join("\0");
    const group = groups.get(identity) ?? [];
    group.push(value);
    groups.set(identity, group);
  }
  for (const group of groups.values()) group.sort(compareRecords);
  return groups;
}

function compareRecords(left: TypecheckDiagnostic, right: TypecheckDiagnostic): number {
  return (
    byteOrder(left.file, right.file) ||
    byteOrder(left.severity, right.severity) ||
    left.line - right.line ||
    left.column - right.column ||
    left.code - right.code ||
    byteOrder(left.message, right.message)
  );
}

function compareDocumented(left: DocumentedDifference, right: DocumentedDifference): number {
  return (
    byteOrder(left.file, right.file) ||
    byteOrder(left.severity, right.severity) ||
    left.line - right.line ||
    left.column - right.column ||
    compareDocumentedSide(left.vize, right.vize) ||
    compareDocumentedSide(left.baseline, right.baseline)
  );
}

function compareDocumentedSide(left: DocumentedSide | null, right: DocumentedSide | null): number {
  if (left == null || right == null) return Number(left != null) - Number(right != null);
  return left.code - right.code || byteOrder(left.message, right.message);
}

function compareShared(left: DiagnosticPair, right: DiagnosticPair): number {
  return (
    byteOrder(left.file, right.file) ||
    byteOrder(left.severity, right.severity) ||
    left.line - right.line ||
    left.column - right.column ||
    left.code - right.code ||
    byteOrder(left.vizeMessage, right.vizeMessage) ||
    byteOrder(left.baselineMessage, right.baselineMessage)
  );
}

function byteOrder(left: string, right: string): number {
  if (left === right) return 0;
  const leftCodePoints = left[Symbol.iterator]();
  const rightCodePoints = right[Symbol.iterator]();
  while (true) {
    const leftPoint = leftCodePoints.next();
    const rightPoint = rightCodePoints.next();
    if (leftPoint.done || rightPoint.done) return leftPoint.done ? -1 : 1;
    const difference = leftPoint.value.codePointAt(0)! - rightPoint.value.codePointAt(0)!;
    if (difference !== 0) return difference;
  }
}

function ratio(count: number, total: number): number {
  return total === 0 ? 0 : count / total;
}
