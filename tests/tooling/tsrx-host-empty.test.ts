import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { mountRow } from "./jsx-vapor-oracle/tsrx-mount.ts";

test("host empty consumers preserve mounted reference behavior and node identity", async () => {
  const root = new URL("../_fixtures/tsrx/mount/", import.meta.url);
  const { rows } = JSON.parse(readFileSync(new URL("mount.json", root), "utf8"));
  const row = rows.find((row: { id: string }) => row.id === "empty/consumer-walks");
  assert.ok(row);
  const code = readFileSync(new URL("empty-consumers.dom.ts", root), "utf8");
  const result = await mountRow(row, code);
  assert.deepEqual(result.vize, result.reference);
});
