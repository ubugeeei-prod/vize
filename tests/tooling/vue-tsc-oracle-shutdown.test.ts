import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { globalRefAdmission } from "./support/type-admission-global-fixtures.ts";
import { mutatedAdmission, typeProofs } from "./support/type-admission-fixtures.ts";
import { workspace } from "./support/upstream/vue-language-tools.ts";
import { vueTscDiagnostics } from "./support/vue-tsc-oracle.ts";

test("the independent Vue oracle retains complete valid, invalid and repaired proofs", () => {
  const row = globalRefAdmission.find((row) => row.name === "CustomFunction");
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
        vueCompilerOptions: { composables: { useTemplateRef: [] } },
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
