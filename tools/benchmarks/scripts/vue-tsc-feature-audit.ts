/** Re-run every documented broken/fixed example with an exact vue-tsc reference. */
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { resolveBackend } from "./benchmark-provenance.mjs";
import { withEmptyUserCache } from "./empty-user-cache.ts";
import { normalizeTypecheckResult, runTypecheckCommand } from "./typecheck-command.mjs";

const root = resolve(import.meta.dirname, "../../..");
const fixtures = join(root, "tests/_fixtures/type-checking-beyond-vue-tsc");
const provider = join(root, "tools/benchmarks/vue-tsc-current/node_modules");
const version = (name: string) =>
  JSON.parse(readFileSync(join(provider, name, "package.json"), "utf8")).version;
const backend = resolveBackend();
assert.ok(backend.ready, backend.reason ?? "native checker unavailable");
const work = mkdtempSync(join(tmpdir(), "vue-tsc-feature-audit-"));
const cases: unknown[] = [];
try {
  for (const name of readdirSync(fixtures).sort()) {
    const original = join(fixtures, name);
    const authored = new Map(
      readdirSync(join(original, "src")).map((file) => [
        file,
        readFileSync(join(original, "src", file), "utf8"),
      ]),
    );
    for (const fixed of [false, true]) {
      const sources = new Map(authored);
      if (fixed)
        for (const file of readdirSync(join(original, "fixed/src")))
          sources.set(file, readFileSync(join(original, "fixed/src", file), "utf8"));
      for (const strictTemplates of [false, true]) {
        const cwd = join(work, `${name}-${fixed ? "fixed" : "authored"}-${strictTemplates}`);
        mkdirSync(join(cwd, "src"), { recursive: true });
        mkdirSync(join(cwd, "node_modules"));
        symlinkSync(join(provider, "vue"), join(cwd, "node_modules/vue"), "dir");
        for (const [file, source] of sources)
          writeFileSync(join(cwd, "src", file.replace(/\.txt$/u, "")), source);
        writeFileSync(
          join(cwd, "tsconfig.json"),
          JSON.stringify(
            {
              compilerOptions: {
                strict: true,
                skipLibCheck: true,
                noEmit: true,
                target: "ESNext",
                module: "ESNext",
                moduleResolution: "Bundler",
                lib: ["ESNext", "DOM"],
                types: [],
              },
              vueCompilerOptions: { strictTemplates },
              include: ["src/**/*.vue"],
            },
            null,
            2,
          ),
        );
        const run = (bin: string, args: string[], format?: string) =>
          withEmptyUserCache((env) => {
            const raw = runTypecheckCommand(bin, args, { cwd, env });
            const report = normalizeTypecheckResult(raw, cwd, format);
            return {
              status: raw.status,
              diagnostics: report.diagnostics,
              stdout: raw.stdout,
              stderr: raw.stderr,
            };
          });
        const vueTsc = run(join(provider, ".bin/vue-tsc"), [
          "--noEmit",
          "--pretty",
          "false",
          "-p",
          "tsconfig.json",
        ]);
        const vize = run(
          join(root, "target/release/vize"),
          [
            "check",
            ".",
            "--no-config",
            "--quiet",
            "--format",
            "json",
            "--tsconfig",
            join(cwd, "tsconfig.json"),
            "--corsa-path",
            backend.corsaPath!,
          ],
          "json",
        );
        cases.push({ name, fixed, strictTemplates, vueTsc, vize });
      }
    }
  }
  writeFileSync(
    join(root, "vue-tsc-feature-audit.json"),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        source: process.env.GITHUB_SHA,
        run: `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`,
        versions: {
          "vue-tsc": version("vue-tsc"),
          typescript: version("typescript"),
          vue: version("vue"),
          native: backend.corsaVersion,
        },
        cases,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`Audited ${cases.length} broken/fixed and default/strict combinations.`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
