import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { globalRefAdmission } from "./support/type-admission-global-fixtures.ts";
import { mutatedAdmission, typeProofs } from "./support/type-admission-fixtures.ts";
import { workspace } from "./support/upstream/vue-language-tools.ts";
import { vueTscDiagnostics, vueTscRuntimeFlags } from "./support/vue-tsc-oracle.ts";

test("the pinned oracle runtime control leaves other Node versions unchanged", () => {
  assert.deepEqual(vueTscRuntimeFlags("24.14.0"), ["--no-maglev-build-code-on-background"]);
  for (const version of ["22.22.0", "24.13.1", "24.14.1", "24.15.0", "26.13.1"]) {
    assert.deepEqual(vueTscRuntimeFlags(version), []);
  }
});

for (const name of ["CustomFunction", "CustomUnknown", "VueGlobalKey"]) {
  test(`the independent Vue oracle retains complete ${name} valid, invalid and repaired proofs`, () => {
    const row = globalRefAdmission.find((row) => row.name === name);
    assert.ok(row);
    const directory = workspace("vue-tsc-shutdown-");
    try {
      fs.writeFileSync(
        path.join(directory, "proofs.ts"),
        typeProofs.replace(
          'declare global { const useTemplateRef: typeof import("vue").useTemplateRef; }',
          `declare global { ${row.ambient} }`,
        ),
      );
      fs.writeFileSync(
        path.join(directory, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            module: "ESNext",
            moduleResolution: "Bundler",
            target: "ES2024",
            lib: ["ES2024", "DOM"],
            types: [],
          },
          vueCompilerOptions: {
            composables: { useTemplateRef: row.vueComposable ? ["useTemplateRef"] : [] },
          },
          include: ["*.vue", "*.ts"],
        }),
      );
      const mutation = mutatedAdmission(row.source, row.mutation);
      const expected = [
        { file: "Probe.vue", line: mutation.line, column: mutation.column, code: mutation.code },
      ];
      for (const [source, diagnostics] of [
        [row.source, []],
        [mutation.source, expected],
        [row.source, []],
      ] as const) {
        fs.writeFileSync(path.join(directory, "Probe.vue"), source);
        assert.deepEqual(vueTscDiagnostics(directory), diagnostics);
      }
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
}
