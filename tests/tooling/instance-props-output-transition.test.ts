import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { beforeSharedInstanceProps } from "../_helpers/instance-props-output-transition.ts";

// The predecessor is one complete alias emitted by the public 0.816 producer.
const previous = readFileSync(
  new URL("../_fixtures/tooling/instance-props-sharing/previous-props.ts.txt", import.meta.url),
  "utf8",
);
const selected =
  "(typeof __vize_slot_host_18_instances.withArguments extends { $props: unknown } ? typeof __vize_slot_host_18_instances.withArguments : typeof __vize_slot_host_18_instances.withoutArguments)";
const shared = `type __KitTabs_Props_1 = import("vize/virtual-ts").$UsageInstanceProps<typeof KitTabs, ${selected}>;\n`;

test("shared instance expressions restore the complete emitted predecessor alias", () => {
  const prefix = "// surrounding bytes remain authenticated\n";
  const suffix = "const untouched = 1;\n";
  for (const module of ["vize/virtual-ts", "vize:virtual-ts"]) {
    const current = shared.replaceAll("vize/virtual-ts", module);
    const before = previous.replaceAll("vize/virtual-ts", module);
    assert.equal(beforeSharedInstanceProps(prefix + current + suffix), prefix + before + suffix);
    assert.equal(beforeSharedInstanceProps(before), before);
  }
});

test("historical byte restoration refuses a changed constructor selection or alias owner", () => {
  for (const changed of [
    shared.replace(".withoutArguments)", ".withArguments)"),
    shared.replace("$UsageInstanceProps<typeof", "$UsageInstanceProps<unknown, typeof"),
    shared.replace("__KitTabs_Props_1", "Foreign"),
  ])
    assert.throws(() => beforeSharedInstanceProps(changed));
});
