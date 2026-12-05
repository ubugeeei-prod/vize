import assert from "node:assert/strict";

function object(value: unknown, keys: string[]): Record<string, unknown> {
  assert(value && typeof value === "object" && !Array.isArray(value));
  assert.deepEqual(Object.keys(value).sort(), [...keys].sort());
  return value as Record<string, unknown>;
}
function array(value: unknown, nonempty = false): unknown[] {
  assert(Array.isArray(value));
  if (nonempty) assert(value.length > 0);
  return value;
}
function text(value: unknown): asserts value is string {
  assert.equal(typeof value, "string");
}
function uint(value: unknown): asserts value is number {
  assert(Number.isSafeInteger(value) && (value as number) >= 0);
}

// Structural completeness, never candidate-authored expected output. Both
// complete source-paired packets remain the actual regression oracle.
export function completePacket(value: unknown, source: string): void {
  const row = object(value, ["separate", "joined"]);
  for (const value of [row.separate, row.joined]) {
    const snapshot = object(value, [
      "css",
      "map",
      "classes",
      "classesComplete",
      "variables",
      "uses",
      "runs",
    ]);
    text(snapshot.css);
    assert(snapshot.css.length > 0);
    assert.equal(typeof snapshot.classesComplete, "boolean");
    array(snapshot.classes, true).forEach(text);
    const map = object(snapshot.map, [
      "version",
      "file",
      "sources",
      "sourcesContent",
      "names",
      "mappings",
    ]);
    assert.equal(map.version, 3);
    assert.equal(map.file, "default.scss");
    assert.deepEqual(map.sources, ["default.scss"]);
    assert.deepEqual(map.sourcesContent, [source]);
    array(map.names).forEach(text);
    text(map.mappings);
    assert(map.mappings.length > 0);
    const span = (value: unknown) => {
      const points = array(value);
      assert.equal(points.length, 2);
      points.forEach(uint);
      assert((points[0] as number) < (points[1] as number));
      assert((points[1] as number) <= Buffer.byteLength(source));
    };
    const variables = array(snapshot.variables, true).map((value) => {
      const variable = object(value, ["name", "span", "value"]);
      text(variable.name);
      text(variable.value);
      span(variable.span);
      return variable;
    });
    for (const value of array(snapshot.uses, true)) {
      const use = object(value, ["span", "declaration", "first", "last", "after"]);
      span(use.span);
      uint(use.declaration);
      assert(use.declaration < variables.length);
      assert.deepEqual(use.first, variables[use.declaration]!.span);
      assert.deepEqual(use.last, variables[use.declaration]!.span);
      if (use.after !== null) span(use.after);
    }
    for (const value of array(snapshot.runs, true)) {
      const run = object(value, ["selector", "selectorSpan", "group", "declarations"]);
      text(run.selector);
      span(run.selectorSpan);
      uint(run.group);
      for (const value of array(run.declarations, true)) {
        const property = object(value, ["name", "value", "nameSpan", "valueSpan", "valueOrigin"]);
        text(property.name);
        text(property.value);
        span(property.nameSpan);
        span(property.valueSpan);
        if (property.valueOrigin !== null) span(property.valueOrigin);
      }
    }
  }
  assert.deepEqual(row.separate, row.joined);
}
