import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import path from "node:path";
import type { NativeApi } from "./imported-props-types.ts";

function withoutTime<T extends { timeMs: number }>(packet: T): Omit<T, "timeMs"> {
  const { timeMs, ...retained } = packet;
  void timeMs;
  return retained;
}

/** Preserve optional fields and unsuccessful rows through both public APIs. */
export function compatibility(native: NativeApi, root: string) {
  const sources = [
    '<script setup lang="ts">definePageMeta({ name: "compatibility" }); const props = withDefaults(defineProps<{ value?: string }>(), { value: "default" })</script><template><section>{{ props.value }}</section></template><style scoped>.value { color: red }</style><docs lang="json">{"value":1}</docs>',
    '<script>export default { name: "CompatibilityProbe" }</script><template><div /></template>',
    "<template><div></template>",
    '<script setup lang="ts">import type { Missing } from "./missing-compatibility-type"; defineProps<Missing>()</script><template><div /></template>',
  ];
  const files = sources.map((source, index) => ({
    path: path.join(root, `Compatibility${index}.vue`),
    source,
  }));
  const options = {
    includeStyles: true,
    includeCustomBlocks: true,
    includeMacroArtifacts: true,
    includeHashes: true,
    includeSourceMap: true,
    inlineTemplate: true,
    nuxtPageMeta: true,
  };
  const single = native.compileSfcBatchWithResults(files, options);
  const together = native.compileSfcBatchForTargets(files, options, [
    { ssr: false },
    { ssr: true },
  ]);
  assert.equal(single.results.length, files.length);
  assert(single.results.some((row) => row.errors.length > 0));
  const first = single.results.at(0);
  assert(first);
  assert(first.styles.length > 0);
  assert(first.customBlocks.length > 0);
  assert(first.macroArtifacts.length > 0);
  const packets = [
    withoutTime(single),
    {
      ...withoutTime(together),
      targets: together.targets.map(withoutTime),
    },
  ];
  return { sha256: createHash("sha256").update(JSON.stringify(packets)).digest("hex"), packets };
}
