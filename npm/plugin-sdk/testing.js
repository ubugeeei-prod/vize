// Test plugin rules through the pipeline `vize lint` runs. Documents are
// lowered by the native host into the same record batches, the host's own
// lint runtime runs the rules in this process, and reports map back to
// authored ranges natively. Nothing here re-implements the host.
// See README.md "Testing rules".
import { Buffer } from "node:buffer";
import { createRequire } from "node:module";
import { defineVizePlugin } from "./v2.js";

const require = createRequire(import.meta.url);
const TEST_PLUGIN = "test";
let native;
let tools;

function host() {
  native ??= require("@vizejs/native");
  if (typeof native.PluginLintHarness !== "function")
    throw new Error("@vizejs/plugin-sdk/testing needs @vizejs/native with PluginLintHarness");
  return native;
}

/** The host's plan resolver and lint runtime, as the lint sidecar imports them. */
export function hostTools() {
  tools ??= import(
    `data:text/javascript;charset=utf-8,${encodeURIComponent(host().pluginToolsModule())}`
  );
  return tools;
}

/** A one-rule plugin entry named `test`; the rule's public ID is `test/<id>`. */
export function testPlugin(rule, options) {
  return defineVizePlugin({
    apiVersion: 2,
    stability: "experimental",
    name: TEST_PLUGIN,
    version: "0.0.0",
    setup(api) {
      api.lint.rule(rule, options);
    },
  })();
}

/**
 * Lint documents with plugin entries through the host pipeline: one native
 * request and one runtime call for all of them.
 */
export async function lintDocuments(entries, documents, { levels = {} } = {}) {
  const { resolvePluginPlan, runPluginLintJobs } = await hostTools();
  const resolved = resolvePluginPlan(entries, { runtime: globalThis.Bun ? "bun" : "node" });
  const harness = new (host().PluginLintHarness)(
    resolved.json,
    resolved.digest,
    JSON.stringify(levels),
  );
  const request = harness.request(
    documents.map(({ code, filename = "Test.vue" }) => ({ filename, source: code })),
  );
  const response =
    request === null ? null : JSON.stringify(runPluginLintJobs(resolved, JSON.parse(request)));
  return harness.answer(response).map((result, index) => ({
    ...result,
    code: documents[index].code,
  }));
}

/** Lint documents with one rule, enabled at its default level or `"error"`. */
export async function lintRule(rule, documents, { options, level } = {}) {
  const enabled = level ?? (rule.defaultLevel === "off" ? "error" : rule.defaultLevel);
  return lintDocuments([testPlugin(rule, options)], documents, {
    levels: { [`${TEST_PLUGIN}/${rule.id}`]: enabled },
  });
}

/** Apply every fix that does not overlap an earlier one, like one `--fix` pass. */
export function applyReportFixes(result) {
  const bytes = Buffer.from(result.code);
  const edits = [];
  for (const diagnostic of result.diagnostics) {
    const fix = diagnostic.fix ?? [];
    if (fix.some((edit) => edits.some((taken) => edit.start < taken.end && taken.start < edit.end)))
      continue;
    edits.push(...fix);
  }
  edits.sort((left, right) => left.start - right.start);
  const parts = [];
  let cursor = 0;
  for (const edit of edits) {
    parts.push(bytes.subarray(cursor, edit.start), Buffer.from(edit.text));
    cursor = edit.end;
  }
  parts.push(bytes.subarray(cursor));
  return Buffer.concat(parts).toString();
}

/** A stable text rendering of lint results, for snapshot tests that opt in. */
export function formatResults(results) {
  return results
    .flatMap((result) =>
      result.diagnostics.map(
        (diagnostic) =>
          `${result.filename}:${diagnostic.start.line}:${diagnostic.start.column}-${diagnostic.end.line}:${diagnostic.end.column} ${diagnostic.severity} ${diagnostic.rule}: ${diagnostic.message}${diagnostic.fix ? ` (fix: ${JSON.stringify(diagnostic.fix.map((edit) => edit.text))})` : ""}`,
      ),
    )
    .join("\n");
}

export { record, runRecords } from "./testing-records.js";
export { testRule } from "./testing-cases.js";
