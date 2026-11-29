import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import {
  validateAutomationSteps,
  automationProgramReferences,
} from "../../tools/support/ci/automation-commands.ts";

import {
  githubHeadingAnchor,
  readWorkflowEntries,
  renderWorkflowCatalog,
} from "../../tools/ci/commands/workflow-catalog.ts";
import {
  legacyWorkflowNames,
  workflowNameViolations,
} from "../../tools/support/ci/workflow-names.ts";
import {
  parseTapCounts,
  writePreviewReadinessReceipt,
} from "../../tools/support/github/docs-preview-readiness.ts";
import { readRepoFile, root } from "./support/github-workflows.ts";
import { withoutGeneratedHeader } from "../../tools/support/ci/generated-header.ts";

test("the flat GitHub workflow directory has a generated navigation catalog", () => {
  const expected = renderWorkflowCatalog(readWorkflowEntries(root));
  assert.equal(
    withoutGeneratedHeader(readRepoFile(".github/workflows/README.md"), "html"),
    expected,
  );
  const headingAnchors = new Set(
    [...expected.matchAll(/^## (.+)$/gmu)].map((match) => githubHeadingAnchor(match[1]!)),
  );
  for (const match of expected.matchAll(/\]\(#([^)]+)\)/gmu)) {
    assert.ok(headingAnchors.has(match[1]!), `catalog link has no heading: #${match[1]}`);
  }
});

test("GitHub heading anchors preserve adjacent separators after punctuation removal", () => {
  assert.equal(
    githubHeadingAnchor("06 SFC, JSX, and compiler correctness"),
    "06-sfc-jsx-and-compiler-correctness",
  );
  assert.equal(githubHeadingAnchor("A & B"), "a--b");
});

test("the extracted docs readiness driver preserves TAP totals", () => {
  assert.deepEqual(
    parseTapCounts("# tests 8\n# pass 8\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n"),
    { tests: 8, pass: 8, fail: 0, cancelled: 0, skipped: 0, todo: 0 },
  );
});

test("every action and workflow step invokes a named program", () => {
  for (const directory of [".github/workflows", ".github/actions"]) {
    const absolute = path.join(root, directory);
    for (const entry of fs.readdirSync(absolute, { recursive: true, encoding: "utf8" })) {
      if (!/\.ya?ml$/u.test(entry)) continue;
      const relative = path.join(directory, entry);
      validateAutomationSteps(relative, parse(readRepoFile(relative)));
    }
  }
});

test("every named automation program is available in the same checkout as its caller", () => {
  // The programs in a scripts directory, the builds of its ush programs included.
  function programFiles(directory: string): string[] {
    if (!fs.existsSync(directory)) return [];
    return fs
      .readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name));
  }
  function check(directory: string, source: string) {
    for (const name of automationProgramReferences(source)) {
      // A shared program, a program of its own, or the build of an ush program.
      assert.match(
        name,
        /^(?:(?:\.\.\/){3,4}(?:tools\/ci\/)?lib\/scripts\/|compiled\/)?[\w.-]+$/u,
        name,
      );
      const program = path.join(directory, name);
      assert.ok(fs.statSync(program, { throwIfNoEntry: false })?.isFile(), program);
    }
  }
  const workflows = path.join(root, ".github/workflows");
  for (const file of fs.readdirSync(workflows).filter((file) => file.endsWith(".yml"))) {
    const stem = path.basename(file, ".yml");
    const moved = path.join(root, "tools/ci/workflows", stem, "scripts");
    const directory = fs.existsSync(moved)
      ? moved
      : path.join(root, ".github/scripts/workflows", stem);
    check(directory, fs.readFileSync(path.join(workflows, file), "utf8"));
    for (const program of programFiles(directory))
      check(directory, fs.readFileSync(program, "utf8"));
  }
  const actions = path.join(root, ".github/actions");
  for (const entry of fs.readdirSync(actions, { recursive: true, withFileTypes: true })) {
    if (entry.name !== "action.yml") continue;
    const directory = path.join(entry.parentPath, "scripts");
    check(directory, fs.readFileSync(path.join(entry.parentPath, entry.name), "utf8"));
    for (const program of programFiles(directory))
      check(directory, fs.readFileSync(program, "utf8"));
  }
});

test("workflow files follow the group-prefixed naming rules", () => {
  const files = fs
    .readdirSync(path.join(root, ".github/workflows"))
    .filter((file) => file.endsWith(".yml"));
  assert.deepEqual(workflowNameViolations(files), []);
  for (const { file, groupId } of readWorkflowEntries(root)) {
    const prefix = /^(\d\d)-/u.exec(file)?.[1];
    if (prefix != null) assert.equal(groupId, prefix, file);
  }
});

test("preview receipts require the added real motion test and retain all resource counts", () => {
  const directory = fs.mkdtempSync(path.join(tmpdir(), "vize-docs-motion-receipt-"));
  const tapFile = path.join(directory, "tests.tap");
  const previous = process.env.GITHUB_SHA;
  const summary = "# tests 9\n# pass 9\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n";
  const passing =
    "ok 2 - source sidebar links suppress real hover transitions under reduced motion\n" + summary;
  try {
    process.env.GITHUB_SHA = "a".repeat(40);
    for (const refused of [
      summary,
      passing + passing,
      passing.replace("# tests 9\n# pass 9", "# tests 8\n# pass 8"),
      passing.replace("under reduced motion\n", "under reduced motion # SKIP\n"),
      passing.replace("# skipped 0", "# skipped 1"),
      passing.replace("# fail 0", "# fail 1"),
    ]) {
      fs.writeFileSync(tapFile, refused);
      assert.throws(() => writePreviewReadinessReceipt(tapFile, directory));
    }
    fs.writeFileSync(tapFile, passing);
    writePreviewReadinessReceipt(tapFile, directory);
    const receipt = JSON.parse(fs.readFileSync(path.join(directory, "receipt.json"), "utf8")) as {
      counts: Record<string, number>;
      sourceSha: string;
    };
    assert.equal(receipt.sourceSha, process.env.GITHUB_SHA);
    assert.deepEqual(receipt.counts, {
      tests: 9,
      pass: 9,
      fail: 0,
      cancelled: 0,
      skipped: 0,
      todo: 0,
    });
  } finally {
    if (previous === undefined) delete process.env.GITHUB_SHA;
    else process.env.GITHUB_SHA = previous;
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("workflow naming rules reject unprefixed, investigative and duplicate names", () => {
  const violations = workflowNameViolations([
    ...legacyWorkflowNames,
    "release.yml",
    "release-jsr.yml",
    "release-verify.yml",
    "release-cadence.yml",
    "release-npm-bootstrap.yml",
    "pkg-pr-new.yml",
    "published-fresh-project.yml",
    "parcel-transformer.yml",
    "deploy-docs.yml",
    "01-check.yml",
    "lsp-check.yml",
    "05-lsp-public-replay.yml",
    "06-template-alias-11822.yml",
    "03-compile-bench.yml",
    "11-sticky-disk.yml",
    "08-sticky-disk.yml",
    "08-deploy-docs.yml",
    "03-vue-benchmarks.yml",
  ]);
  assert.deepEqual(violations, [
    "lsp-check.yml: name must be NN-<subject>.yml",
    '05-lsp-public-replay.yml: "public" names an investigation',
    '05-lsp-public-replay.yml: "replay" names an investigation',
    '06-template-alias-11822.yml: "11822" is an issue or version number',
    '03-compile-bench.yml: group 03 already implies "bench"',
    "08-sticky-disk.yml: subject is already used by 11-sticky-disk.yml",
    "08-deploy-docs.yml: subject is already used by deploy-docs.yml",
  ]);
});
