import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

import { compiler, plain } from "./support/vue2-pinned-oracle.ts";

type Fixture = {
  version: string;
  cases: { source: string; errors: unknown[]; render: string }[];
};

const fixture: Fixture = JSON.parse(
  fs.readFileSync(
    new URL(
      "../_fixtures/differential/compiler/malformed-bind-15183/vue2-class-style.json",
      import.meta.url,
    ),
    "utf8",
  ),
);

test("pinned Vue 2 special-attribute transforms omit empty unmodified bindings", () => {
  assert.equal(fixture.version, "2.7.16");
  for (const entry of fixture.cases) {
    const result = compiler.compile(entry.source, { outputSourceRange: true });
    assert.deepEqual(plain(result.errors), entry.errors, entry.source);
    assert.equal(result.render, entry.render, entry.source);
  }
});
