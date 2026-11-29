import { stripVTControlCharacters } from "node:util";

/** What one job step recorded about itself in the Actions job log. */
export interface StepLogEvidence {
  /** The environment the runner printed for the step. */
  environment: ReadonlyMap<string, string>;
  /** Every case outcome the step's test runner printed. A repeated case keeps its worst outcome. */
  outcomes: ReadonlyMap<string, "passed" | "failed" | "skipped">;
}

const TIMESTAMP = /^﻿?\d{4}-\d{2}-\d{2}T[\d:.]+Z /u;
const ENVIRONMENT = /^ {2}([A-Za-z_]\w*): (.*)$/u;
const LIBTEST = /^test (\S+) \.\.\. (ok|FAILED|ignored)(?:,.*)?$/u;
const BUN = /^\((pass|fail|skip|todo)\) (.+?)(?: \[[\d.]+m?s\])?$/u;
const OUTCOMES = {
  ok: "passed",
  pass: "passed",
  FAILED: "failed",
  fail: "failed",
  ignored: "skipped",
  skip: "skipped",
  todo: "skipped",
} as const;
const SEVERITY = { passed: 0, skipped: 1, failed: 2 } as const;

/**
 * Reads one step out of a job log.
 *
 * `command` is the first line of the step's `run` program as the runner prints
 * it, or its last path segment for a sourced workflow script. Exactly one step
 * must match. A test runner may interleave other output with its case lines, so
 * only complete case lines count.
 */
export function stepLogEvidence(log: string, command: string): StepLogEvidence {
  const lines = stripVTControlCharacters(log)
    .split(/\r?\n/u)
    .map((line) => line.replace(TIMESTAMP, ""));
  const starts = lines.flatMap((line, index) => (line.startsWith("##[group]Run ") ? [index] : []));
  const named = starts.filter((index) => {
    const program = lines[index].slice("##[group]Run ".length);
    return program === command || program.endsWith(`/${command}"`);
  });
  if (named.length !== 1) throw new Error(`${command}: ${named.length} steps match, expected 1`);
  const start = named[0];
  const end = starts.find((index) => index > start) ?? lines.length;
  const section = lines.slice(start + 1, end);
  const header = section.indexOf("##[endgroup]");
  if (header === -1) throw new Error(`${command}: the step log has no header`);

  const environment = new Map<string, string>();
  const variables = section.indexOf("env:");
  for (const line of variables === -1 ? [] : section.slice(variables + 1, header)) {
    const variable = ENVIRONMENT.exec(line);
    if (variable) environment.set(variable[1], variable[2]);
  }
  const outcomes = new Map<string, "passed" | "failed" | "skipped">();
  for (const line of section.slice(header + 1)) {
    const libtest = LIBTEST.exec(line);
    const bun = libtest ? null : BUN.exec(line);
    const name = libtest?.[1] ?? bun?.[2];
    const result = libtest?.[2] ?? bun?.[1];
    if (name === undefined || result === undefined) continue;
    const outcome = OUTCOMES[result as keyof typeof OUTCOMES];
    const previous = outcomes.get(name);
    if (previous === undefined || SEVERITY[outcome] > SEVERITY[previous])
      outcomes.set(name, outcome);
  }
  return { environment, outcomes };
}
