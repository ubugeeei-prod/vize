import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readPublicPropsPredecessor } from "./support/public-instance-props-snapshot.ts";
import {
  beforeAuthoredOptionsMetadata,
  beforeSharedInstanceProps,
} from "../_helpers/instance-props-output-transition.ts";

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

test("Options metadata restores the full captured predecessor without touching authored types", () => {
  const snapshot = readPublicPropsPredecessor(
    "crates/vize_canon/src/batch/virtual_project/snapshots/vize_canon__batch__virtual_project__tests__register_vue_file_rewrites_options_api_export_default.snap",
  ).toString("utf8");
  const source = snapshot.slice(snapshot.indexOf("\n---\n") + 5);
  const predecessor = readFileSync(
    new URL("../_fixtures/tooling/instance-props-sharing/previous-options.ts.txt", import.meta.url),
    "utf8",
  );
  const authored =
    'type Authored = { readonly __vizeAuthoredOptions: true };\nconst text = "readonly __vizeAuthoredOptions: true;";\n';
  assert.equal(beforeAuthoredOptionsMetadata(source + authored), predecessor + authored);
  assert.equal(beforeAuthoredOptionsMetadata(predecessor), predecessor);
  assert.equal(beforeAuthoredOptionsMetadata(authored), authored);
  assert.throws(() =>
    beforeAuthoredOptionsMetadata(
      source.replace("__vizeAuthoredOptions: true;", "__vizeAuthoredOptions: false;"),
    ),
  );
});
