import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import {
  assertOrderedEvents,
  FakeAuthoredLspSession,
} from "./support/fake-authored-lsp-session.ts";
import { exerciseAuthoredLspOracle } from "./support/real-project-lsp-authored-oracle.ts";
import {
  assertRangeInDocument,
  normalizeDiagnostics,
  readOracleDocument,
  responseEvidence,
  sortLocations,
} from "./support/real-project-lsp-authored-utils.ts";
import type { LspAuthoredOracle } from "./support/real-project-lsp-report.ts";

test("real-project LSP exercises authored binding and component boundary features", async () => {
  const workspace = createFixtureWorkspace("vize-authored-lsp-");
  const session = new FakeAuthoredLspSession(workspace);
  try {
    const result = await exerciseAuthoredLspOracle(session, workspace, fixtureOracle());

    assert.equal(result.completion.count, 2);
    assert.equal(result.definition.count, 1);
    assert.equal(result.hover.count, 1);
    assert.equal(result.references.count, 2);
    assert.equal(result.rename.count, 2);
    assert.deepEqual(result.templateBindingDiagnostics, {
      count: 0,
      sha256: "01ba4719c80b6fe911b091a7c05124b64eeece964e09c058ef8f9805daca546b",
    });
    for (const evidence of [
      result.completion,
      result.componentDefinition,
      result.definition,
      result.hover,
      result.references,
      result.rename,
    ]) {
      assert.ok(Number.isFinite(evidence.durationMs));
      assert.ok(evidence.durationMs >= 0);
    }
    assert.deepEqual(result.dependencyCompletion, {
      baselineContainsProbe: false,
      changedContainsProbe: true,
      repairedContainsProbe: false,
    });
    assert.equal(result.fileLifecycle.createdDefinition.count, 1);
    assert.equal(result.fileLifecycle.renamedDefinition.count, 1);
    assert.equal(result.fileLifecycle.deletedDefinition.count, 0);
    assert.equal(result.fileLifecycle.deletedImporterDiagnostics.count, 1);
    assert.equal(result.fileLifecycle.restoredDefinition.count, 1);
    const orderedEvents = [
      ["textDocument/didOpen:1:Binding.vue", "textDocument/publishDiagnostics:1:Binding.vue"],
      ["textDocument/didOpen:1:FeatureChild.vue", "textDocument/didChange:2:FeatureChild.vue"],
      [
        "textDocument/publishDiagnostics:1:FeatureParent.vue",
        "textDocument/didChange:2:FeatureParent.vue",
      ],
      ["textDocument/didChange:2:FeatureParent.vue", "workspace/didCreateFiles"],
      ["workspace/didCreateFiles", "workspace/symbol"],
      ["workspace/willRenameFiles", "workspace/didRenameFiles"],
      [
        "workspace/didDeleteFiles:$OracleRenamedFeatureChild.vue",
        "textDocument/publishDiagnostics:7:FeatureParent.vue",
      ],
      [
        "workspace/didDeleteFiles:$OracleRenamedFeatureChild.vue",
        "textDocument/didChange:8:FeatureParent.vue",
      ],
      ["textDocument/didChange:8:FeatureParent.vue", "textDocument/didClose:FeatureParent.vue"],
      ["textDocument/didClose:FeatureParent.vue", "textDocument/didClose:FeatureChild.vue"],
      ["textDocument/didClose:FeatureChild.vue", "textDocument/didClose:Binding.vue"],
    ] as const;
    assertOrderedEvents(session.events, orderedEvents);
    const withoutLifecycleDeletion = session.events.filter(
      (event) => !event.startsWith("workspace/didDeleteFiles:$OracleRenamedFeatureChild.vue"),
    );
    assert.ok(
      withoutLifecycleDeletion.includes("workspace/didDeleteFiles:$OracleFeatureChild.vue"),
      "the mutant must retain the earlier overlay deletion",
    );
    assert.throws(
      () => assertOrderedEvents(withoutLifecycleDeletion, orderedEvents),
      /missing event: workspace\/didDeleteFiles:\$OracleRenamedFeatureChild\.vue/,
    );
    assert.deepEqual(session.openFiles, []);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("authored LSP oracle fails closed when an enabled feature returns no result", async () => {
  const workspace = createFixtureWorkspace("vize-authored-lsp-null-");
  const session = new FakeAuthoredLspSession(workspace, "textDocument/hover");
  try {
    await assert.rejects(
      () => exerciseAuthoredLspOracle(session, workspace, fixtureOracle()),
      /hover must resolve the authored title binding/,
    );
    assert.deepEqual(session.openFiles, []);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("authored LSP oracle compares a dependency repair with its complete publication", async () => {
  const workspace = createFixtureWorkspace("vize-authored-lsp-repair-");
  const session = new FakeAuthoredLspSession(workspace);
  session.staleDependencyRepair = "partial";
  try {
    await exerciseAuthoredLspOracle(session, workspace, fixtureOracle());
    assert.ok(
      session.events.includes(
        "textDocument/publishDiagnostics:4:FeatureChild.vue:stale-dependency-repair-skipped",
      ),
      "dependency repair must skip the partial publication's moved probe-era type answer",
    );
    assert.deepEqual(session.openFiles, []);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("authored LSP oracle ignores unrelated diagnostics while proving dependency repair", async () => {
  const workspace = createFixtureWorkspace("vize-authored-lsp-unrelated-repair-");
  const session = new FakeAuthoredLspSession(workspace);
  session.unrelatedDependencyRepairDiagnostic = true;
  try {
    const result = await exerciseAuthoredLspOracle(session, workspace, fixtureOracle());
    assert.deepEqual(result.dependencyCompletion, {
      baselineContainsProbe: false,
      changedContainsProbe: true,
      repairedContainsProbe: false,
    });
    assert.deepEqual(session.openFiles, []);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("authored LSP oracle rejects a dependency repair that keeps probe-era diagnostics", async () => {
  const workspace = createFixtureWorkspace("vize-authored-lsp-stale-repair-");
  const session = new FakeAuthoredLspSession(workspace);
  session.staleDependencyRepair = "terminal";
  try {
    await assert.rejects(
      () => exerciseAuthoredLspOracle(session, workspace, fixtureOracle()),
      /Diagnostics observed for \S+\/FeatureChild\.vue version 4: .*vizeOracleProbe/,
    );
    assert.deepEqual(session.openFiles, []);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

for (const [name, labels, failure] of [
  ["accepts the complete declared event", ["v-if", "active", "@update:modelValue"], null],
  ["rejects a missing declared event", ["v-if", "active"], /completion set size drifted/],
  [
    "rejects an undeclared extra event",
    ["v-if", "active", "@update:modelValue", "@phantom"],
    /completion set size drifted/,
  ],
  [
    "rejects an event at the wrong rank",
    ["v-if", "@update:modelValue", "active"],
    /completion rank/,
  ],
] as const) {
  test(`authored LSP oracle ${name}`, async () => {
    const workspace = createFixtureWorkspace("vize-authored-lsp-event-");
    const child = path.join(workspace, "FeatureChild.vue");
    fs.writeFileSync(
      child,
      fs
        .readFileSync(child, "utf8")
        .replace("</script>", "const model = defineModel<string>()\n</script>"),
    );
    const session = new FakeAuthoredLspSession(workspace);
    const request = session.request.bind(session);
    session.request = async (method, params) => {
      const response = await request(method, params);
      if (method !== "textDocument/completion") return response;
      const probe = (response as Array<{ label: string }>).some(
        (item) => item.label === "vize-oracle-probe",
      );
      return [...labels, ...(probe ? ["vize-oracle-probe"] : [])].map((label) => ({ label }));
    };
    const oracle = fixtureOracle();
    oracle.componentBoundary.completionItemCount = 3;
    oracle.componentBoundary.completionItems.push({ label: "@update:modelValue", rank: 2 });
    try {
      if (failure == null) {
        const result = await exerciseAuthoredLspOracle(session, workspace, oracle);
        assert.equal(result.completion.count, 3);
        assert.deepEqual(result.dependencyCompletion, {
          baselineContainsProbe: false,
          changedContainsProbe: true,
          repairedContainsProbe: false,
        });
      } else {
        await assert.rejects(() => exerciseAuthoredLspOracle(session, workspace, oracle), failure);
      }
      assert.deepEqual(session.openFiles, []);
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  });
}

test("authored LSP oracle preserves its primary failure when cleanup also fails", async () => {
  const workspace = createFixtureWorkspace("vize-authored-lsp-cleanup-");
  const session = new FakeAuthoredLspSession(workspace, "textDocument/hover", true);
  try {
    await assert.rejects(
      () => exerciseAuthoredLspOracle(session, workspace, fixtureOracle()),
      /hover must resolve the authored title binding/,
    );
    assert.deepEqual(session.openFiles, ["Binding.vue"]);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("fake authored diagnostics cannot match another document at the same version", async () => {
  const workspace = createFixtureWorkspace("vize-authored-lsp-diagnostic-uri-");
  const session = new FakeAuthoredLspSession(workspace);
  try {
    session.seedDocument("Binding.vue", "<template />\n");
    session.seedDocument("FeatureChild.vue", "<template />\n");
    const bindingUri = pathToFileURL(path.join(workspace, "Binding.vue")).href;
    const diagnostics = (await session.waitForNotification(
      "textDocument/publishDiagnostics",
      (value) => {
        const payload = value as { uri?: string; version?: number };
        return payload.uri === bindingUri && payload.version === 1;
      },
    )) as { uri: string };
    assert.equal(diagnostics.uri, bindingUri);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("authored LSP utilities fail with portable evidence and diagnostics", () => {
  const workspace = createFixtureWorkspace("vize-authored-lsp-utils-");
  try {
    assert.throws(
      () => readOracleDocument(workspace, "Missing.vue"),
      /authored oracle file is missing: Missing\.vue/,
    );

    const sorted = sortLocations([
      { uri: "file:///workspace/ä.vue", range: range(0, 0, 1) },
      { uri: "file:///workspace/z.vue", range: range(0, 0, 1) },
    ]);
    assert.deepEqual(
      sorted.map((location) => location.uri),
      ["file:///workspace/z.vue", "file:///workspace/ä.vue"],
    );

    const firstOutside = pathToFileURL(path.join(os.tmpdir(), "machine-a", "external.ts")).href;
    const secondOutside = pathToFileURL(path.join(os.tmpdir(), "machine-b", "external.ts")).href;
    assert.deepEqual(
      responseEvidence({ uri: firstOutside, z: 1, ä: 2 }, 1, workspace),
      responseEvidence({ ä: 2, z: 1, uri: secondOutside }, 1, workspace),
    );

    const transientSessionDiagnostic = (session: string) => ({
      code: 6263,
      message:
        `Module '/private/var/folders/x/T/vize-canon/editor/sessions/${session}/projects/0123abc/src/BaseButton.vue' was resolved to ` +
        `'/private/var/folders/x/T/vize-canon/editor/sessions/${session}/projects/0123abc/src/BaseButton.d.vue', but '--allowArbitraryExtensions' is not set.`,
      range: range(0, 1, 2),
      severity: 1,
      source: "typescript",
    });
    assert.deepEqual(
      normalizeDiagnostics([transientSessionDiagnostic("session-A1")]),
      normalizeDiagnostics([transientSessionDiagnostic("session-B2")]),
    );
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

function createFixtureWorkspace(prefix: string): string {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  fs.writeFileSync(
    path.join(workspace, "Binding.vue"),
    `<script setup lang="ts">\ndefineProps<{ title: string }>()\n</script>\n<template>{{ title }}</template>\n`,
  );
  fs.writeFileSync(
    path.join(workspace, "FeatureChild.vue"),
    `<script setup lang="ts">\ndefineProps<{\n  active?: boolean;\n}>()\n</script>\n`,
  );
  fs.writeFileSync(
    path.join(workspace, "FeatureParent.vue"),
    `<script setup lang="ts">\nimport FeatureChild from './FeatureChild.vue'\n</script>\n<template><FeatureChild /></template>\n`,
  );
  return workspace;
}

function fixtureOracle(): LspAuthoredOracle {
  return {
    componentBoundary: {
      componentFile: "FeatureChild.vue",
      completionItemCount: 2,
      completionItems: [
        { label: "v-if", rank: 0 },
        { label: "active", rank: 1 },
      ],
      dependencyEdit: {
        anchor: "  active?: boolean;\n",
        completionLabel: "vize-oracle-probe",
        replacement: "  active?: boolean;\n  vizeOracleProbe?: boolean;\n",
      },
      importerFile: "FeatureParent.vue",
      tagAnchor: "<FeatureChild ",
      tagName: "FeatureChild",
    },
    fileLifecycle: {
      copiedFile: "$OracleFeatureChild.vue",
      copiedImportSpecifier: "./$OracleFeatureChild.vue",
      markerInsertionAnchor: '<script setup lang="ts">\n',
      markerSymbol: "__vizeFileLifecycleMarker__",
      originalImportSpecifier: "./FeatureChild.vue",
      renamedFile: "$OracleRenamedFeatureChild.vue",
      renamedImportSpecifier: "./$OracleRenamedFeatureChild.vue",
    },
    templateBinding: {
      declarationAnchor: "{ title: string }",
      file: "Binding.vue",
      hoverContains: ["const title: string"],
      renameTo: "renamedTitle",
      symbol: "title",
      usageAnchor: "{{ title }}",
    },
  };
}

function range(line: number, start: number, end: number) {
  return { start: { line, character: start }, end: { line, character: end } };
}

test("each additional binding use requires one distinct reference and rename edit", async () => {
  const workspace = createFixtureWorkspace("vize-extra-usage-");
  try {
    const file = path.join(workspace, "Binding.vue");
    fs.writeFileSync(
      file,
      fs.readFileSync(file, "utf8").replace("</template>", '<p :id="title" /></template>'),
    );
    const oracle = fixtureOracle();
    oracle.templateBinding.additionalUsageAnchors = ["{{ title }}"];
    await assert.rejects(
      exerciseAuthoredLspOracle(new FakeAuthoredLspSession(workspace), workspace, oracle),
      /distinct occurrence/,
    );
    oracle.templateBinding.additionalUsageAnchors = [':id="title"'];
    const extra = range(3, 29, 34);
    const uri = pathToFileURL(file).href;
    class MultiUseSession extends FakeAuthoredLspSession {
      includeRename = false;
      override async request(method: string, params: unknown): Promise<unknown> {
        const result = await super.request(method, params);
        if (method === "textDocument/references") {
          assert.ok(Array.isArray(result));
          result.push({ uri, range: extra });
        }
        if (method === "textDocument/rename" && this.includeRename) {
          const edit = result as { changes: Record<string, unknown[]> };
          edit.changes[uri]!.push({ range: extra, newText: oracle.templateBinding.renameTo });
        }
        return result;
      }
    }
    await assert.rejects(
      exerciseAuthoredLspOracle(new FakeAuthoredLspSession(workspace), workspace, oracle),
      /references must cover exactly/,
    );
    await assert.rejects(
      exerciseAuthoredLspOracle(new MultiUseSession(workspace), workspace, oracle),
      /rename must edit exactly/,
    );
    const session = new MultiUseSession(workspace);
    session.includeRename = true;
    const result = await exerciseAuthoredLspOracle(session, workspace, oracle);
    assert.equal(result.references.count, 3);
    assert.equal(result.rename.count, 3);
    assert.equal(result.authoredAnchors.count, 7);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("component definition ranges use ordered UTF-16 positions inside authored lines", () => {
  const source = "😀a\r\nxy\rz\n";
  const check = (line: number, character: number, last = line, column = character) =>
    assertRangeInDocument(
      { start: { line, character }, end: { line: last, character: column } },
      source,
      "Child.vue",
    );
  check(0, 2, 0, 3);
  check(1, 2, 2, 1);
  check(3, 0);
  assert.throws(() => check(0, 4), /start character is invalid/);
  assert.throws(() => check(0, 0, 1, 3), /end character is invalid/);
  assert.throws(() => check(0, 1.5), /start character is invalid/);
  assert.throws(() => check(0.5, 0), /start line is invalid/);
  assert.throws(() => check(0, 3, 0, 2), /reversed/);
  assert.throws(() => check(1, 0, 0, 3), /reversed/);
});
