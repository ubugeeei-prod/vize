import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { forwardEcosystemNativeSlots } from "../_helpers/ecosystem-native-slot-successor.ts";

const displayNames = JSON.parse(
  fs.readFileSync(
    new URL("../_fixtures/ecosystem-current-packet-463bb/display-names.json", import.meta.url),
    "utf8",
  ),
) as { files: Array<{ file: string; virtualTs: string }> };

test("the native-slot successor refuses unobserved complete module bodies", () => {
  const file = "src/UiLibraries.vue";
  const original = displayNames.files.find((row) => row.file === file)!.virtualTs;
  for (const changed of [
    original + "\n",
    original.replaceAll("\n", "\r\n"),
    original.replace("Nuxt UI", "unreviewed input"),
    original.replace(
      "  (undefined as unknown as __UCard_Check_15)({\n",
      "  (undefined as unknown as __UCard_Check_15)({\n".repeat(2),
    ),
  ]) {
    assert.notEqual(changed, original);
    assert.throws(() => forwardEcosystemNativeSlots(file, changed), /whole predecessor/);
  }
});
