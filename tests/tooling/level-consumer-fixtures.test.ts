import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { newLevelConsumerCases } from "../../.x/support/compat/github/level-consumer-fixtures.ts";
import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";

for (const product of ["compiler", "linter", "typechecker"]) {
  const manifest = JSON.parse(
    readFileSync(`tests/_fixtures/differential/${product}/manifest.json`, "utf8"),
  );
  const rows = manifest.levelConsumerCases;
  const read = (_side: "base" | "head", path: string) => {
    try {
      return readFileSync(recordedSource(path));
    } catch {
      return null;
    }
  };

  test(`${product}: historical receipts supply no coverage and do not freeze live sources`, () => {
    const result = newLevelConsumerCases(product, rows, rows, () => {
      throw new Error("historical receipt read live sources");
    });
    assert.deepEqual(result.ids, []);
    assert.equal(result.sources.size, 0);
    assert.throws(
      () => newLevelConsumerCases(product, undefined, rows, () => Buffer.from("changed input")),
      /source\/input identity/,
    );
  });

  test(`${product}: a receipt cannot cover an unrelated or later source change`, () => {
    for (const mutate of [
      (row: any) => {
        row.adapter = "batch-typechecker-fixture-v1";
      },
      (row: any) => {
        row.sources[0].after = "0".repeat(64);
      },
      (row: any) => {
        row.sources.push({
          path: "crates/vize_canon/src/unrelated.rs",
          before: "0".repeat(64),
          after: "0".repeat(64),
        });
      },
      (row: any) => {
        row.tests = [];
      },
    ]) {
      const changed = structuredClone(rows);
      mutate(changed[0]);
      assert.throws(() => newLevelConsumerCases(product, undefined, changed, read), /unregistered/);
    }
    assert.throws(
      () =>
        newLevelConsumerCases(product, undefined, rows, (side, path) =>
          side === "base" ? null : read(side, path),
        ),
      /base source\/input identity/,
    );
    assert.throws(() => newLevelConsumerCases(product, rows, undefined, read), /registered case/);
  });
}
