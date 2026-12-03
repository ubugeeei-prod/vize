import assert from "node:assert/strict";
import test from "node:test";
import { diagnostic, diagnosticValue } from "./provider.ts";

test("native diagnostic tags distinguish undefined NaN both infinities strings and null in every slot", () => {
  const raw = [
    undefined,
    NaN,
    Infinity,
    -Infinity,
    "undefined",
    "NaN",
    "Infinity",
    "-Infinity",
    null,
    0,
  ];
  assert.deepEqual(diagnosticValue(raw), [
    { $native: "undefined" },
    { $native: "non-finite", value: "NaN" },
    { $native: "non-finite", value: "Infinity" },
    { $native: "non-finite", value: "-Infinity" },
    "undefined",
    "NaN",
    "Infinity",
    "-Infinity",
    null,
    0,
  ]);
});

test("Less boundary extract slots and optional call fields retain absence text ordering and unmodified stacks", () => {
  const emitted: string[] = [];
  const native = {
    message: "native error",
    name: "LessError",
    stack: "first frame\nsecond frame",
    extract: [undefined, "original 雪😀 line", undefined],
    callLine: NaN,
    callExtract: undefined,
    toString() {
      return "full native text\nsecond line";
    },
  };
  assert.deepEqual(
    diagnostic(native, (text) => emitted.push(text)),
    {
      text: "full native text\nsecond line",
      message: "native error",
      name: "LessError",
      stack: "first frame\nsecond frame",
      fields: {
        extract: [{ $native: "undefined" }, "original 雪😀 line", { $native: "undefined" }],
        callLine: { $native: "non-finite", value: "NaN" },
        callExtract: { $native: "undefined" },
      },
    },
  );
  assert.deepEqual(emitted, ["full native text\nsecond line\n", "first frame\nsecond frame\n"]);
});

test("raw native text and complete stack precede structured refusal without changing non-diagnostic JSON", () => {
  const emitted: string[] = [];
  const native = {
    message: "native",
    stack: "all frames",
    extract: [Symbol("unsupported")],
    toString() {
      return "native text";
    },
  };
  assert.throws(() => diagnostic(native, (text) => emitted.push(text)), /Expected an object/);
  assert.deepEqual(emitted, ["native text\n", "all frames\n"]);
  // Ordinary null/string/finite JSON stays ordinary diagnostic data.
  assert.deepEqual(diagnosticValue([null, "NaN", 1]), [null, "NaN", 1]);
});
