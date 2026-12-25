import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { nativeBetaDtoProducerCustody } from "../../.x/support/compat/github/native-beta-dto-fixtures.ts";

const dependencies = [
  "tests/tooling/support/native-beta-dto/sdk-shutdown-ack-order.ts",
  "tests/_fixtures/byte-custody/tests/tooling/support/native-beta-dto/historical-registered-unavailable-root-warning.fa006d73d06d.ts",
  "tests/tooling/support/native-beta-dto/historical-sdk-cancellation-warning.ts",
  "tests/_fixtures/byte-custody/tests/tooling/support/native-beta-dto/audit-wire.7f3bd02cd6ca.ts",
];
const read = (_side: "base" | "head", path: string): Buffer | null => {
  try {
    return fs.readFileSync(recordedSource(path));
  } catch {
    return null;
  }
};

void test("finite terminal observers retain the five exact original producer bindings", () => {
  assert.equal(nativeBetaDtoProducerCustody(read).length, 5);
});

void test("every new observer and frozen predecessor remains required with exact physical and runtime bytes", () => {
  for (const dependency of dependencies)
    for (const replacement of [
      null,
      Buffer.from("changed observation\n"),
      Buffer.concat([
        fs.readFileSync(recordedSource(dependency)),
        Buffer.from("\ntype ChangedContract = unknown;\n"),
      ]),
    ])
      assert.throws(
        () =>
          nativeBetaDtoProducerCustody((side, path) =>
            path === dependency ? replacement : read(side, path),
          ),
        dependency,
      );
});
