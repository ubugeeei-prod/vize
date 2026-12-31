import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import type * as Native from "@vizejs/native";

void test("a full group shares one native type-resolution turn", async (t) => {
  // Install the counter before the adapter captures the native function.
  const binding = createRequire(import.meta.url)("@vizejs/native") as typeof Native;
  const { compileSfc } = binding;
  let calls = 0;
  let callsAtFirstMicrotask = 0;
  t.mock.method(binding, "compileSfc", (...args: Parameters<typeof compileSfc>) => {
    if (++calls === 1) {
      // The native wrapper closes its shared type-resolution turn here.
      queueMicrotask(() => {
        callsAtFirstMicrotask = calls;
      });
    }
    return compileSfc(...args);
  });
  const { compileLoaderFile } = await import("./compiler.ts");
  const compilation = {};
  const requests = Array.from({ length: 32 }, async (_, i) =>
    compileLoaderFile(compilation, `Component${i}.vue`, "<template><div/></template>", {
      // Distinct runtimes exercise individual calls even with native batching.
      compilerOptions: { runtimeModuleName: `runtime-${i}` },
    }),
  );
  await Promise.all(requests);
  assert.equal(callsAtFirstMicrotask, 32);
  assert.equal(calls, 32);
});
