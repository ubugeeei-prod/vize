// The serial PR report gates check out only their script closure.
// A full checkout cost 13–14 s per report on the PR critical path.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { toolingProgram } from "./support/program-path.ts";
import { parse } from "yaml";
import { localImportInputs } from "../../tools/support/compat/github/plan-tooling-tests.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
type Step = { uses?: string; run?: string; with?: Record<string, unknown> };
const reports = [[".github/workflows/check.yml", "test-report"]] as const;

for (const [file, id] of reports) {
  await test(`${id} checks out exactly its gate's runtime closure`, (t) => {
    const steps: Step[] = parse(readFileSync(join(root, file), "utf8")).jobs[id].steps;
    const checkout = steps.find((step) => step.uses?.startsWith("actions/checkout@"));
    assert.equal(checkout?.with?.["sparse-checkout-cone-mode"], false);
    assert.equal(checkout?.with?.["fetch-depth"], 1);
    const sparse = String(checkout?.with?.["sparse-checkout"]).trim().split("\n");
    const scripts = steps.flatMap((step) =>
      [...(step.run ?? "").matchAll(/\bnode (tools\/\S+\.(?:ts|mjs))/g)].map((match) => match[1]),
    );
    assert.deepEqual(
      scripts,
      [
        "tools/support/compat/github/composed-check-report.ts",
        "tools/support/compat/github/comment-test-report.ts",
      ],
      "one authoritative composed gate plus the existing advisory reporter",
    );
    const files = [
      ...new Set(
        scripts.flatMap((script) => {
          const closure = localImportInputs(script, root, new Set(), true) as {
            complete: boolean;
            files: string[];
          };
          assert.equal(closure.complete, true, "literal import closure: " + script);
          return closure.files;
        }),
      ),
    ].filter((path) => existsSync(join(root, path)));
    const actions = steps
      .filter((step) => step.uses?.startsWith("./"))
      .map((step) => `/${step.uses!.slice(2)}/`);
    assert.deepEqual(
      [...sparse].sort(),
      ["/package.json", ...actions, ...files.map((path) => `/${path}`)].sort(),
    );

    // The gate module loads from a tree holding only the sparse paths.
    const scratch = mkdtempSync(join(tmpdir(), "vize-report-closure-"));
    t.after(() => rmSync(scratch, { recursive: true, force: true }));
    for (const entry of sparse) {
      const path = entry.replace(/^\/|\/$/g, "");
      mkdirSync(dirname(join(scratch, path)), { recursive: true });
      cpSync(join(root, path), join(scratch, path), { recursive: true });
    }
    for (const script of scripts) {
      const entry = pathToFileURL(join(scratch, script)).href;
      execFileSync(process.execPath, [toolingProgram("process/import-selected-module.js"), entry], {
        cwd: scratch,
        stdio: "pipe",
      });
    }
  });
}
