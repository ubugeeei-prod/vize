import assert from "node:assert/strict";
import { array, keys, object, string } from "./literal-style-io.ts";
export type Case = {
  id: string;
  language: "scss" | "sass" | "less" | "stylus";
  rawLanguage: string;
  fileName: string;
  body: string;
  source: string;
  expected: "compiled" | "error";
  dependencies: Record<string, string>;
};
export function cases(value: unknown): Case[] {
  const output = array(value, "all fixed source-defined cases").map((value): Case => {
    const row = keys(
      value,
      ["id", "language", "rawLanguage", "fileName", "body", "source", "expected", "dependencies"],
      "fixed case",
    );
    const id = string(row.id, "case id");
    assert(/^[a-z0-9-]+$/.test(id));
    const language = string(row.language, "canonical dialect");
    assert(
      language === "scss" || language === "sass" || language === "less" || language === "stylus",
    );
    const expected = string(row.expected, "declared outcome");
    assert(expected === "compiled" || expected === "error");
    const fileName = string(row.fileName, "controlled leaf");
    assert(!/[\\/]/.test(fileName) && fileName !== "." && fileName !== "..");
    const dependencies: Record<string, string> = {};
    for (const [name, source] of Object.entries(object(row.dependencies, "owned dependencies"))) {
      assert(/^[a-z.]+$/.test(name) && name !== "." && name !== "..");
      dependencies[name] = string(source, "whole dependency");
    }
    return {
      id,
      language,
      rawLanguage: string(row.rawLanguage, "original alias"),
      fileName,
      body: string(row.body, "whole original body"),
      source: string(row.source, "whole original SFC"),
      expected,
      dependencies,
    };
  });
  assert.equal(output.length, 36);
  assert.equal(new Set(output.map((row) => row.id)).size, 36);
  assert.equal(output.filter((row) => row.expected === "compiled").length, 32);
  assert.equal(output.filter((row) => row.expected === "error").length, 4);
  return output;
}
