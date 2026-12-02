import assert from "node:assert/strict";
import type { Observation, Result, Trace, Warning } from "./vue1-pinned-getter.ts";

type Span = [number, number];
type ExpectedOutcome = {
  result: Result | null;
  trace: Trace[];
  warnings: Warning[];
  noop: boolean;
};
type Primary = {
  input: string;
  tokens: unknown;
  expression: string;
  getterBody: string;
  authoredPreparedSpan: Span;
};
export type Case = {
  id: string;
  source: string;
  blockSpan: Span;
  path: number[];
  callbackSpan: Span;
  callback: string;
  width: number;
  indentWidth: number;
  lineEnding: "Lf";
  expected: string;
  primary: {
    before: Primary;
    after: Primary;
    scope: string;
    outcomes: Record<"test" | "production", ExpectedOutcome>;
  };
};
export type Control = {
  id: string;
  scope: string;
  semanticCredit: false;
  input: string;
  tokens: unknown;
  expression: string | null;
  getterBody: string | null;
  outcomes: Record<"test" | "production", ExpectedOutcome>;
};
export function verifyOutcome(actual: Observation, expected: ExpectedOutcome, label: string) {
  assert.deepEqual(
    { result: actual.result, trace: actual.trace, warnings: actual.warnings, noop: actual.noop },
    expected,
    label,
  );
  if (actual.result?.kind === "throw") {
    assert.ok(actual.error, `${label} retains the whole actual thrown error`);
    assert.deepEqual(
      { name: actual.error.name, message: actual.error.message },
      actual.result.error,
    );
    assert.ok(actual.error.ownProperties.length > 0);
    const stack = (
      actual.error.ownProperties as Array<{
        key: string;
        value: { kind: string; value?: unknown };
      }>
    ).find((entry) => entry.key === "stack");
    assert.equal(stack?.value.kind, "string");
    assert.ok(typeof stack?.value.value === "string" && stack.value.value.length > 0);
  } else {
    assert.equal(actual.error, null);
  }
}

export function verifyGetter(actual: Observation, body: string | null, label: string) {
  if (actual.expression === null) {
    assert.deepEqual(actual.expressionRecordKeys, []);
    assert.equal(actual.getterSource, null);
    assert.equal(actual.getterName, null);
    return;
  }
  assert.deepEqual(actual.expressionRecordKeys, ["exp", "get"], label);
  if (actual.noop) {
    assert.equal(actual.getterName, "noop");
    assert.equal(actual.getterSource, "function noop() {}");
  } else {
    assert.equal(actual.getterName, "anonymous");
    assert.equal(actual.getterSource, `function anonymous(scope\n) {\nreturn ${body};\n}`, label);
  }
}

export function utf8Slice(source: string, span: Span): string {
  const bytes = Buffer.from(source);
  assert.equal(span.length, 2);
  assert.ok(span.every((offset) => Number.isSafeInteger(offset) && offset >= 0));
  assert.ok(span[0] <= span[1] && span[1] <= bytes.length);
  const selected = bytes.subarray(span[0], span[1]);
  const text = selected.toString("utf8");
  assert.deepEqual(Buffer.from(text), selected, "both endpoints are UTF-8 boundaries");
  return text;
}
