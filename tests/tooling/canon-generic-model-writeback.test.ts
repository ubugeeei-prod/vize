import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  check,
  compareIdentity,
  diagnosticIdentity,
  workspace,
} from "./support/upstream/vue-language-tools.ts";
import { vueTscDiagnostics } from "./support/vue-tsc-oracle.ts";

const originalChild = fs.readFileSync(
  new URL(
    "../_fixtures/differential/typechecker/generic-model-writeback-14523/Comp.vue.txt",
    import.meta.url,
  ),
  "utf8",
);
const originalApp = fs.readFileSync(
  new URL(
    "../_fixtures/differential/typechecker/generic-model-writeback-14523/App.vue.txt",
    import.meta.url,
  ),
  "utf8",
);
const fixedEmits = fs.readFileSync(
  new URL(
    "../_fixtures/differential/typechecker/generic-model-writeback-14523/emits.ts.txt",
    import.meta.url,
  ),
  "utf8",
);

for (const [name, defaulted, widened, otherProp, strict, count] of [
  ["defaulted", true, false, false, true, 0],
  ["inferred", false, false, false, true, 0],
  ["defaulted-widened", true, true, false, true, 1],
  ["inferred-widened", false, true, false, true, 1],
  ["other-prop", true, false, true, true, 1],
  ["static-imported-emits", true, false, false, true, 1],
  ["loose", true, true, false, false, 0],
] as const) {
  test(`generic model write-back retains per-usage inference: ${name}`, async () => {
    const directory = workspace("generic-model-writeback-");
    try {
      let child = originalChild;
      if (!defaulted) child = child.replace(" = string | null", "");
      if (widened) child = child.replace("[value: T]", "[value: T | number]");
      if (name === "static-imported-emits") {
        child = child
          .replace("defineProps", "import type { Emits } from './emits';\ndefineProps")
          .replace("defineEmits<{ 'update:modelValue': [value: T] }>()", "defineEmits<Emits>()");
        fs.writeFileSync(path.join(directory, "emits.ts"), fixedEmits);
      }
      let app = originalApp;
      if (otherProp) {
        child = child.replace("modelValue?: T", "modelValue?: NoInfer<T>; choices: readonly T[]");
        app = app.replace('v-model="role"', `v-model="role" :choices="['a', 'b', 'c'] as const"`);
      }
      fs.writeFileSync(path.join(directory, "Comp.vue"), child);
      fs.writeFileSync(path.join(directory, "App.vue"), app);
      fs.writeFileSync(
        path.join(directory, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            target: "ESNext",
            module: "ESNext",
            moduleResolution: "Bundler",
            types: [],
          },
          vueCompilerOptions: { strictTemplates: strict },
          include: ["*.vue"],
        }),
      );
      const expected = vueTscDiagnostics(directory).sort(compareIdentity);
      assert.deepEqual(
        expected,
        count === 0 ? [] : [{ file: "App.vue", line: 9, column: 18, code: 2322 }],
      );
      assert.deepEqual(
        (await check(directory)).map(diagnosticIdentity).sort(compareIdentity),
        expected,
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
}
