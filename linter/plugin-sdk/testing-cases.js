// Typed valid, invalid and refused cases for one rule, as plain functions any
// test runner can register. The valid and invalid cases of one options value
// lint in one batch through the host pipeline; each case then checks its own
// result.
import { AssertionError } from "node:assert";
import { applyReportFixes, lintRule } from "./testing.js";

const OPEN = "«";
const CLOSE = "»";

/**
 * Turn `spec` into named cases. Register them with any runner:
 * `for (const { name, run } of testRule(rule, spec)) test(name, run);`
 */
export function testRule(rule, spec) {
  const batches = new Map();
  // A refused case lints alone, so its refusal cannot fail other cases.
  const lint = (options, code, filename, alone = false) => {
    const key = alone ? Symbol("refused") : JSON.stringify(options ?? null);
    let batch = batches.get(key);
    if (batch === undefined) {
      batch = { documents: [], results: undefined };
      batches.set(key, batch);
    }
    const index = batch.documents.push({ code, filename }) - 1;
    return async () => {
      batch.results ??= lintRule(rule, batch.documents, { options, level: spec.level }).then(
        (results) => ({ results }),
        (error) => ({ error }),
      );
      const outcome = await batch.results;
      if (outcome.error) throw outcome.error;
      return outcome.results[index];
    };
  };
  const cases = [];
  for (const [index, entry] of (spec.valid ?? []).entries()) {
    const test = typeof entry === "string" ? { code: entry } : entry;
    const result = lint(test.options ?? spec.options, test.code, test.filename);
    cases.push({
      name: test.name ?? `valid #${index + 1}`,
      async run() {
        const { diagnostics } = await result();
        if (diagnostics.length > 0)
          fail(`expected no reports, got:\n${diagnostics.map(describe).join("\n")}`, test);
      },
    });
  }
  for (const [index, test] of (spec.invalid ?? []).entries()) {
    const { code, ranges } = markers(test.code);
    const result = lint(test.options ?? spec.options, code, test.filename);
    cases.push({
      name: test.name ?? `invalid #${index + 1}`,
      async run() {
        const found = await result();
        checkReports(rule, test, found, ranges);
        checkOutput(test, found);
      },
    });
  }
  for (const [index, test] of (spec.refused ?? []).entries()) {
    const result = lint(test.options ?? spec.options, test.code, test.filename, true);
    cases.push({
      name: test.name ?? `refused #${index + 1}`,
      async run() {
        try {
          await result();
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const matches =
            typeof test.refuses === "string"
              ? message.includes(`[plugin/${test.refuses}]`) || error?.code === test.refuses
              : test.refuses.test(message);
          if (!matches) fail(`refused with a different error: ${message}`, test);
          return;
        }
        fail("expected the host to refuse this case", test);
      },
    });
  }
  return cases;
}

function checkReports(rule, test, found, ranges) {
  const expected = test.errors;
  const actual = found.diagnostics;
  if (ranges.length > 0 && ranges.length !== expected.length)
    fail(`${ranges.length} «» ranges for ${expected.length} expected reports`, test);
  if (actual.length !== expected.length)
    fail(
      `expected ${expected.length} reports, got ${actual.length}:\n${actual.map(describe).join("\n")}`,
      test,
    );
  expected.forEach((error, index) => {
    const diagnostic = actual[index];
    const template = rule.messages[error.messageId];
    if (template === undefined) fail(`unknown message id \`${error.messageId}\``, test);
    const want = {
      message: render(template, error.data ?? {}),
      ...(error.severity === undefined ? {} : { severity: error.severity }),
      ...position(error, ranges[index]),
    };
    const got = {
      message: diagnostic.message,
      ...(want.severity === undefined ? {} : { severity: diagnostic.severity }),
      ...(want.line === undefined ? {} : { line: diagnostic.start.line }),
      ...(want.column === undefined ? {} : { column: diagnostic.start.column }),
      ...(want.endLine === undefined ? {} : { endLine: diagnostic.end.line }),
      ...(want.endColumn === undefined ? {} : { endColumn: diagnostic.end.column }),
    };
    if (JSON.stringify(got) !== JSON.stringify(want))
      throw new AssertionError({
        message: `${test.name ?? "invalid case"}: report ${index + 1} differs`,
        actual: got,
        expected: want,
        operator: "deepStrictEqual",
      });
  });
}

function checkOutput(test, found) {
  const fixed = found.diagnostics.some((diagnostic) => diagnostic.fix);
  if (test.output === undefined) {
    if (fixed) fail("the reports carry fixes; assert them with `output`", test);
    return;
  }
  if (test.output === null) {
    if (fixed) fail("expected no fix", test);
    return;
  }
  const output = applyReportFixes(found);
  if (output !== test.output)
    throw new AssertionError({
      message: `${test.name ?? "invalid case"}: fixed output differs`,
      actual: output,
      expected: test.output,
      operator: "strictEqual",
    });
}

/** Strip `«…»` markers; each marks the range of the report with its index. */
function markers(source) {
  const ranges = [];
  const open = [];
  let code = "";
  let line = 1;
  let column = 1;
  for (const character of source) {
    if (character === OPEN) {
      open.push({ line, column });
      continue;
    }
    if (character === CLOSE) {
      const start = open.pop();
      if (start === undefined) throw new TypeError("unbalanced « » markers");
      ranges.push({ start, end: { line, column }, at: start });
      continue;
    }
    code += character;
    if (character === "\n") {
      line++;
      column = 1;
    } else column += character.length;
  }
  if (open.length > 0) throw new TypeError("unbalanced « » markers");
  // Reports arrive in source order; nested markers sort by their opening.
  ranges.sort((left, right) => left.at.line - right.at.line || left.at.column - right.at.column);
  return { code, ranges };
}

function position(error, range) {
  if (range !== undefined)
    return {
      line: range.start.line,
      column: range.start.column,
      endLine: range.end.line,
      endColumn: range.end.column,
    };
  const at = {};
  for (const key of ["line", "column", "endLine", "endColumn"])
    if (error[key] !== undefined) at[key] = error[key];
  return at;
}

/** `{name}` placeholders, rendered like the host renders them. */
function render(template, data) {
  let output = "";
  let rest = template;
  for (let open = rest.indexOf("{"); open !== -1; open = rest.indexOf("{")) {
    const close = rest.indexOf("}", open + 1);
    if (close === -1) break;
    output += rest.slice(0, open) + String(data[rest.slice(open + 1, close)]);
    rest = rest.slice(close + 1);
  }
  return output + rest;
}

function describe(diagnostic) {
  return `  ${diagnostic.start.line}:${diagnostic.start.column}-${diagnostic.end.line}:${diagnostic.end.column} ${diagnostic.message}`;
}

function fail(message, test) {
  throw new AssertionError({ message: `${test.name ?? test.code}: ${message}` });
}
