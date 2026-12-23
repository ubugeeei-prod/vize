import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isEntrypoint } from "../../../command-runtime.ts";
import { checkerAnswered, LABEL_HOVER } from "../lsp-five-case-session.ts";
import {
  captureIdentity,
  workspace,
  type LspCapture,
  type LspRow,
} from "../lsp-five-case-worker.ts";
import type { LspExample } from "../lsp-five-case.ts";
import { productExamples } from "../lsp-five-case-receipts.ts";
import { EDITOR_PRODUCTS, inEditors, type EditorHost } from "./product.ts";
import type { EditorWindow } from "./window.ts";

/** What one window showed for the files it opened, in the order it opened them. */
export function windowRows(
  id: string,
  host: EditorHost,
  examples: LspExample[],
  window: EditorWindow,
): LspRow[] {
  const { report } = window;
  assert.ok(report, `${host.name} reported nothing: ${window.output}`);
  assert.equal(report.failure, null);
  assert.equal(report.editor, host.version);
  assert.equal(report.files.length, examples.length);
  return examples.map((example, index) => {
    const looks = report.files[index]!;
    // Editors name an art file; the bare server cases open it as Vue.
    const language = example.sourceKind === "art-vue" ? "art-vue" : example.languageId;
    assert.deepEqual(
      looks.map((look) => ({ text: look.text, language: look.language })),
      example.steps.map(({ text }) => ({ text, language })),
      `${host.name} holds the authored text`,
    );
    const markup = example.sourceKind === "jsx" || example.sourceKind === "tsx";
    return {
      host: id,
      observes: host.observes,
      vue: example.vue,
      sourceKind: example.sourceKind,
      case: example.case,
      filename: example.filename,
      published: looks.map(({ diagnostics }) => diagnostics),
      // The log line of a JSX pass does not depend on the checker's answer.
      checked: looks.map(({ uri, version, hover }) =>
        markup ? hover === LABEL_HOVER : checkerAnswered(window.log, uri, version),
      ),
      exit: { editor: window.status, signal: window.signal, servers: window.serverExits },
    };
  });
}

/** argv: <product> <vize-lsp> <installed runtimes> [packages the editors install] */
async function main() {
  const [name, server, runtimes, ...packages] = process.argv.slice(2);
  assert.ok(name && server && runtimes, "Usage: worker.ts PRODUCT SERVER RUNTIMES [PACKAGE...]");
  const product = EDITOR_PRODUCTS[name];
  assert.ok(product, name);
  const binary = realpathSync(server);
  mkdirSync("sessions");
  const planned = productExamples(product);
  const windows = Map.groupBy(planned, (example) => `${example.vue}-${example.case}`);
  const played: { id: string; examples: LspExample[]; window: EditorWindow }[] = [];
  const vue: Record<string, string> = {};
  for (const [id, host] of Object.entries(product.hosts))
    for (const [group, examples] of windows) {
      const directory = path.resolve(`workspace-${id}-${group}`);
      const project = workspace(directory, examples[0]!.vue, runtimes);
      vue[examples[0]!.vue] = project.vue;
      const files = examples.map(({ filename, steps }) => {
        const file = path.join(project.app, "src", filename);
        writeFileSync(file, steps[0]!.text);
        return { file, steps };
      });
      const window = await host.play(binary, project.app, files, packages);
      const session = path.join("sessions", `${id}-${group}.json`);
      writeFileSync(session, JSON.stringify(window, null, 2));
      played.push({ id, examples, window });
    }
  // Every window is on disk before one of them decides the verdict.
  const seen = new Map<string, LspRow>();
  for (const { id, examples, window } of played)
    for (const row of windowRows(id, product.hosts[id]!, examples, window))
      seen.set(JSON.stringify([id, row.vue, row.case, row.filename]), row);
  const version = execFileSync(binary, ["--version"], { encoding: "utf8" }).trim();
  const capture: LspCapture = {
    ...captureIdentity(binary),
    version: inEditors(version, product.hosts),
    vue,
    ...(product.notDriven ? { notDriven: product.notDriven } : {}),
    rows: Object.keys(product.hosts).flatMap((id) =>
      planned.map((example) => {
        const row = seen.get(JSON.stringify([id, example.vue, example.case, example.filename]));
        assert.ok(row, `${id} opened ${example.vue} ${example.case} ${example.filename}`);
        return row;
      }),
    ),
  };
  writeFileSync("lsp.json", JSON.stringify(capture, null, 2), { flag: "wx" });
}

if (isEntrypoint(import.meta.url)) await main();
