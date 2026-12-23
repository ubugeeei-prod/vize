import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isEntrypoint } from "../../command-runtime.ts";
import {
  LSP_LAYOUTS,
  LSP_VUE_LINES,
  lspExamples,
  type Diagnostic,
  type LspExample,
  type LspVueLine,
} from "./lsp-five-case.ts";
import { LspFiveCaseSession } from "./lsp-five-case-session.ts";
import { nativeLibc } from "./native-libc.ts";

export interface LspRow {
  /** The editor that showed the row, for a product with editors. */
  host?: string;
  /** Where that editor's diagnostics were read. */
  observes?: string;
  vue: string;
  sourceKind: string;
  case: string;
  filename: string;
  published: Diagnostic[][];
  /** Whether the type checker answered for each published version. */
  checked: boolean[];
  exit: unknown;
}
export interface LspCapture {
  node: string;
  bun?: string;
  os: string;
  architecture: string;
  glibc: string | null;
  muslLoader?: string;
  binary: string;
  sha256: string;
  version: string;
  vue: Record<string, string>;
  notDriven?: string[];
  rows: LspRow[];
}

const json = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value, null, 2));

/** A monorepo application on one Vue line that reads a referenced project through an alias. */
export function workspace(root: string, line: LspVueLine, runtimes: string) {
  const { mode, runtime } = LSP_VUE_LINES[line];
  const app = path.join(root, "packages/app");
  const shared = path.join(root, "packages/shared");
  mkdirSync(path.join(app, "src/real"), { recursive: true });
  mkdirSync(path.join(shared, "src"), { recursive: true });
  const modules = realpathSync(path.join(runtimes, runtime, "node_modules"));
  symlinkSync(modules, path.join(root, "node_modules"), "junction");
  json(path.join(root, "package.json"), {
    private: true,
    type: "module",
    workspaces: ["packages/*"],
    // The server only starts a TypeScript that the project declares.
    dependencies: { typescript: "*", vue: "*" },
  });
  json(path.join(app, "package.json"), { name: "app", private: true, type: "module" });
  json(path.join(shared, "package.json"), { name: "shared", private: true, type: "module" });
  const compilerOptions = {
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "bundler",
    strict: true,
    allowJs: true,
    checkJs: true,
    jsx: "preserve",
    ...(LSP_VUE_LINES[line].removedApis ? { jsxImportSource: "vue" } : {}),
  };
  json(path.join(shared, "tsconfig.json"), {
    compilerOptions: { ...compilerOptions, composite: true, outDir: "dist" },
    include: ["src"],
  });
  json(path.join(app, "tsconfig.json"), {
    compilerOptions: {
      ...compilerOptions,
      noEmit: true,
      paths: { "@shared/*": ["../shared/src/*"] },
    },
    include: ["src"],
    references: [{ path: "../shared" }],
  });
  writeFileSync(
    path.join(shared, "src/label.ts"),
    "/* 雪🌸 */ export const label: string = String(1);\n",
  );
  writeFileSync(
    path.join(app, "vite.config.mjs"),
    `export default { vue: { compiler: { compatibility: { vueVersion: "${mode}" } }, typeChecker: { jsxTypecheck: true } } };\n`,
  );
  writeFileSync(
    path.join(app, "src/Leaf.vue"),
    '<script setup lang="ts">\ndefineProps<{ title: string }>();\ndefineEmits<{ click: [] }>();\n</script>\n\n<template>\n  <p>{{ title }}<slot /></p>\n</template>\n',
  );
  for (const layout of LSP_LAYOUTS) {
    const directory = path.join(app, "src", layout);
    if (layout !== "symlink") mkdirSync(directory);
    else {
      symlinkSync(path.join(app, "src/real"), directory, "junction");
      assert.ok(lstatSync(directory).isSymbolicLink());
    }
  }
  const vue = JSON.parse(readFileSync(path.join(modules, "vue/package.json"), "utf8")) as {
    version: string;
  };
  return { app, vue: vue.version };
}

/** Drive one selector's documents through one server process, from open to exit. */
export async function observeLsp(
  server: string,
  app: string,
  examples: LspExample[],
  record: (name: string, value: unknown) => void,
): Promise<LspRow[]> {
  const session = new LspFiveCaseSession(server, app);
  const rootUri = pathToFileURL(app).href;
  const open: Pick<LspRow, "published" | "checked">[] = [];
  try {
    const { capabilities } = (await session.request("initialize", {
      processId: process.pid,
      rootUri,
      capabilities: { textDocument: { publishDiagnostics: { versionSupport: true } } },
      initializationOptions: { editor: true, lint: true, typecheck: true },
      workspaceFolders: [{ uri: rootUri, name: "app" }],
    })) as { capabilities: { positionEncoding?: string; textDocumentSync?: unknown } };
    // An omitted encoding means UTF-16 in the protocol.
    assert.equal(capabilities.positionEncoding ?? "utf-16", "utf-16");
    session.notify("initialized", {});
    for (const example of examples) {
      const file = path.join(app, "src", example.filename);
      const uri = pathToFileURL(file).href;
      const saved = example.steps[0]!.text;
      writeFileSync(file, saved);
      const published: Diagnostic[][] = [];
      const checked: boolean[] = [];
      for (const [index, step] of example.steps.entries()) {
        const version = index + 1;
        if (step.edit)
          session.notify("textDocument/didChange", {
            textDocument: { uri, version },
            contentChanges: [step.edit],
          });
        else
          session.notify("textDocument/didOpen", {
            textDocument: { uri, languageId: example.languageId, version, text: step.text },
          });
        const result = await session.complete(uri, version);
        // The log line of a JSX pass does not depend on the checker's answer.
        if (example.sourceKind === "jsx" || example.sourceKind === "tsx")
          result.checked = await session.knowsLabel(uri, step.text);
        const label = `${example.vue} ${example.sourceKind} ${example.case} ${example.filename} step ${index}`;
        assert.ok(result.checked, `${label}: the type checker did not answer`);
        assert.deepEqual(result.diagnostics, step.diagnostics, label);
        published.push(result.diagnostics);
        checked.push(result.checked);
        assert.equal(readFileSync(file, "utf8"), saved, "unsaved edits never reach the disk");
      }
      session.notify("textDocument/didClose", { textDocument: { uri } });
      open.push({ published, checked });
    }
    const exit = await session.shutdown();
    assert.deepEqual(exit, { answer: null, code: 0, signal: null, trailingBytes: 0 });
    return examples.map((example, index) => ({
      vue: example.vue,
      sourceKind: example.sourceKind,
      case: example.case,
      filename: example.filename,
      ...open[index]!,
      exit,
    }));
  } finally {
    session.kill();
    const { vue, sourceKind, case: kase } = examples[0]!;
    record(`${vue}-${sourceKind}-${kase}`, {
      publications: session.publications,
      serverRequests: session.serverRequests,
      stderr: session.stderr,
    });
  }
}

/** The runtime and image that every capture names. */
export function captureIdentity(binary: string) {
  return {
    node: process.version,
    ...(process.versions.bun ? { bun: process.versions.bun } : {}),
    os: process.platform,
    architecture: process.arch,
    ...nativeLibc(),
    binary,
    sha256: createHash("sha256").update(readFileSync(binary)).digest("hex"),
  };
}

async function main() {
  const [server, runtimes] = process.argv.slice(2);
  assert.ok(server && runtimes, "Usage: lsp-five-case-worker.ts SERVER RUNTIMES");
  const binary = realpathSync(server);
  mkdirSync("sessions");
  const groups = Map.groupBy(
    lspExamples(),
    (example) => `${example.vue}/${example.sourceKind}/${example.case}`,
  );
  const rows: LspRow[] = [];
  const vue: Record<string, string> = {};
  let index = 0;
  for (const examples of groups.values()) {
    const line = examples[0]!.vue;
    const project = workspace(path.resolve(`workspace-${index++}`), line, runtimes);
    vue[line] = project.vue;
    rows.push(
      ...(await observeLsp(binary, project.app, examples, (name, value) =>
        json(path.join("sessions", `${name}.json`), value),
      )),
    );
  }
  const capture: LspCapture = {
    ...captureIdentity(binary),
    version: execFileSync(binary, ["--version"], { encoding: "utf8" }).trim(),
    vue,
    rows,
  };
  writeFileSync("lsp.json", JSON.stringify(capture, null, 2), { flag: "wx" });
}

if (isEntrypoint(import.meta.url)) await main();
