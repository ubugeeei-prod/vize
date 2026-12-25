import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { assertNativeDomValueHelper } from "../../.x/benchmarks/scripts/typecheck-native-dom-helper-proof.ts";

const sdk = readFileSync(
  new URL("../../cli/npm/vize/virtual-ts-globals.d.ts", import.meta.url),
  "utf8",
);
const projection = 'import type {} from "vize/virtual-ts-checker-strict";';

test("shared native values require the source-owned SDK's exact structural helper", () => {
  assertNativeDomValueHelper(projection, sdk);
  for (const changed of [
    sdk.replace(/type \$DomElementProp[^;]+;/u, "type $DomElementProp<M, T, P> = any;"),
    sdk.replace(/type \$DomElementProp[^;]+;/u, ""),
    sdk + "\ntype $DomElementProp<M, T, P> = any;",
  ])
    assert.throws(() => assertNativeDomValueHelper(projection, changed));
  assert.throws(() => assertNativeDomValueHelper(projection));
  assert.throws(() =>
    assertNativeDomValueHelper(projection.replace("checker-strict", "unchecked"), sdk),
  );
  assert.throws(() =>
    assertNativeDomValueHelper(projection + "\ntype $DomElementProp<M, T, P> = any;", sdk),
  );
  assert.throws(() =>
    assertNativeDomValueHelper(
      projection + '\nimport type { Unsafe as $DomElementProp } from "untrusted";',
      sdk,
    ),
  );
});
