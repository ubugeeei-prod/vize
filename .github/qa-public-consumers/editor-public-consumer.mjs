import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import Module, { createRequire } from "node:module";
import { createHash } from "node:crypto";
import vm from "node:vm";

const [extensionDirectory, typescriptFile, observation] = process.argv.slice(2);
assert(extensionDirectory && typescriptFile, "Pass extracted public extension directory and existing typescript.js");
const require = createRequire(import.meta.url);
const ts = require(path.resolve(typescriptFile));
const pluginFile = path.resolve(extensionDirectory, "node_modules/@vizejs/typescript-vue-plugin/import-resolution.cjs");
const bundleFile = path.resolve(extensionDirectory, "dist/extension.cjs");
const hostFile = path.resolve(extensionDirectory, "node_modules/@vizejs/typescript-vue-plugin/virtual-modules.cjs");
const sha256 = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

// Execute the public resolver host. Only native code generation is controlled:
// these checks qualify JavaScript resolution and navigation, not a native image.
function installControlledPublicHost(host) {
  const engine = {
    native: { generateVueLanguageCode: () => JSON.stringify({ text: "export default 1;\n", extension: ".tsx", mappings: [], diagnostics: [] }) },
    toUtf16LanguageProjection: (_source, raw) => JSON.parse(raw),
  };
  const loaded = new Module(hostFile);
  loaded.filename = hostFile;
  loaded.paths = Module._nodeModulePaths(path.dirname(hostFile));
  const publicRequire = createRequire(hostFile);
  loaded.require = (name) => name === "./provider.cjs" ? { loadNative: () => engine } : publicRequire(name);
  loaded._compile(fs.readFileSync(hostFile, "utf8"), hostFile);
  return loaded.exports.installVueVirtualModules(ts, { languageServiceHost: host, serverHost: ts.sys, project: { updateGraph() {} } });
}

function checkNavigation() {
  const { resolveVueImportDefinition } = require(pluginFile);
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-public-editor-")));
  try {
    const files = {
      "src/import.mts": 'import Selected from "conditional";\nSelected;\n',
      "src/require.cts": 'import Selected from "conditional";\nSelected;\n',
      "node_modules/conditional/package.json": JSON.stringify({ name: "conditional", exports: { ".": { import: "./import.mts", require: "./require.cts" } } }),
      "node_modules/conditional/import.mts": 'export { default } from "./Import.vue";\n',
      "node_modules/conditional/require.cts": 'export { default } from "./Require.vue";\n',
      "node_modules/conditional/Import.vue": "<template>ESM</template>\n",
      "node_modules/conditional/Require.vue": "<template>CommonJS</template>\n",
    };
    for (const [name, source] of Object.entries(files)) {
      const file = path.join(project, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, source);
    }
    const options = { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, noLib: true, types: [], allowNonTsExtensions: true };
    const host = {
      ...ts.sys,
      useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
      getCompilationSettings: () => options,
      getCurrentDirectory: () => project,
      getDefaultLibFileName: () => "/lib.d.ts",
      getScriptFileNames: () => ["src/import.mts", "src/require.cts"].map((name) => path.join(project, name)),
      getScriptVersion: () => "1",
      getScriptSnapshot(file) {
        const text = ts.sys.readFile(file);
        return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
      },
    };
    const virtual = installControlledPublicHost(host);
    assert(virtual, "the public resolver host must install with a controlled producer");
    const service = ts.createLanguageService(host);
    try {
      const support = { virtual };
      const actual = [];
      for (const [entry, component] of [["src/import.mts", "Import.vue"], ["src/require.cts", "Require.vue"]]) {
        for (const marker of ["conditional", "Selected;"]) {
          const result = resolveVueImportDefinition(ts, support, path.join(project, entry), files[entry].lastIndexOf(marker) + 1, service);
          actual.push({ entry, marker, component: result && path.basename(result.definition.fileName) });
          assert.equal(result?.definition.fileName, path.join(project, "node_modules/conditional", component));
        }
      }
      return actual;
    } finally { service.dispose(); virtual.dispose(); }
  } finally { fs.rmSync(project, { recursive: true, force: true }); }
}

function checkLinkedPathIdentity() {
  const { resolveVueImportDefinition } = require(pluginFile);
  const main = "/project/main.mts";
  const text = 'import { Card } from "aliased";\nCard;\n';
  const files = {
    [main]: text,
    "/store/aliased/index.mts": 'export { default as Card } from "./Card.vue";\n',
    "/store/aliased/Card.vue": "declare const Card: {}; export default Card;\n",
  };
  const resolve = (name, containingFile) => {
    const requested = name === "aliased"
      ? "/project/node_modules/aliased/index.mts"
      : path.posix.resolve(path.posix.dirname(containingFile), name);
    const physical = requested.replace("/project/node_modules/aliased/", "/store/aliased/");
    return Object.hasOwn(files, physical) ? {
      resolvedFileName: physical,
      ...(physical !== requested ? { originalPath: requested } : {}),
      extension: physical.endsWith(".mts") ? ts.Extension.Mts : ts.Extension.Ts,
    } : undefined;
  };
  const host = {
    getCompilationSettings: () => ({ noLib: true, allowNonTsExtensions: true, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext }),
    getCurrentDirectory: () => "/project",
    getDefaultLibFileName: () => "/lib.d.ts",
    getScriptFileNames: () => [main],
    getScriptVersion: () => "1",
    getScriptKind: () => ts.ScriptKind.TS,
    getScriptSnapshot: (file) => Object.hasOwn(files, file) ? ts.ScriptSnapshot.fromString(files[file]) : undefined,
    fileExists: (file) => Object.hasOwn(files, file),
    readFile: (file) => files[file],
    resolveModuleNames: (names, containingFile) => names.map((name) => resolve(name, containingFile)),
  };
  const service = ts.createLanguageService(host);
  try {
    const support = { virtual: { get: () => undefined, resolve } };
    const actual = [];
    for (const marker of ["aliased", "Card;"]) {
      const result = resolveVueImportDefinition(ts, support, main, text.lastIndexOf(marker) + 1, service);
      actual.push({ marker, file: result?.definition.fileName });
      assert.equal(result?.definition.fileName, "/project/node_modules/aliased/Card.vue");
    }
    return actual;
  } finally { service.dispose(); }
}

async function checkPublishedBundleTrust() {
  const trustListeners = new Set();
  const calls = [];
  const logs = [];
  const disposable = () => ({ dispose() {} });
  const event = () => disposable();
  const generic = new Proxy(function () { return generic; }, {
    get(_target, name) { return name === "then" ? undefined : generic; },
    construct() { return generic; },
  });
  const uri = (file) => ({ scheme: "file", fsPath: file, path: file, toString: () => `file://${file}` });
  const workspace = new Proxy({
    isTrusted: false,
    workspaceFolders: [],
    textDocuments: [{ languageId: "vue", uri: uri("/fixture/App.vue") }],
    onDidGrantWorkspaceTrust(listener) { trustListeners.add(listener); return { dispose: () => trustListeners.delete(listener) }; },
    onDidOpenTextDocument: event,
    onDidChangeConfiguration: event,
    onDidChangeWorkspaceFolders: event,
    getConfiguration: () => ({ get: (_key, fallback) => fallback, inspect: () => undefined }),
    findFiles: async () => [],
  }, { get(target, name) { return name in target ? target[name] : generic; } });
  const vscode = new Proxy({
    workspace,
    window: new Proxy({
      createOutputChannel: () => ({ appendLine: (line) => logs.push(line), dispose() {}, show() {} }),
      createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {} }),
    }, { get(target, name) { return name in target ? target[name] : generic; } }),
    commands: { registerCommand: disposable, executeCommand: async (...args) => { calls.push(args); return [".vue"]; } },
    extensions: { getExtension: () => ({ activate: async () => {} }) },
    Uri: { file: uri, parse: (value) => uri(value.replace(/^file:\/\//, "")), joinPath: (base, ...parts) => uri(path.join(base.fsPath, ...parts)) },
    StatusBarAlignment: { Right: 2 },
    ConfigurationTarget: { Global: 1, Workspace: 2 },
    EventEmitter: class { event = event; fire() {} dispose() {} },
    Disposable: class { dispose() {} static from() { return disposable(); } },
  }, { get(target, name) { return name in target ? target[name] : generic; } });
  const module = { exports: {} };
  const context = vm.createContext({
    module, exports: module.exports,
    require: (name) => name === "vscode" ? vscode : require(name),
    __filename: bundleFile, __dirname: path.dirname(bundleFile),
    process, Buffer, URL, TextEncoder, TextDecoder, console,
    setTimeout: () => ({ unref() {} }), clearTimeout() {},
    setInterval: () => ({ unref() {} }), clearInterval() {},
    setImmediate, clearImmediate, queueMicrotask,
  });
  new vm.Script(fs.readFileSync(bundleFile, "utf8"), { filename: bundleFile }).runInContext(context);
  const extensionContext = {
    subscriptions: [], extensionPath: path.resolve(extensionDirectory),
    extension: { packageJSON: { version: "public-consumer" } },
    globalState: { get: () => true, update: async () => {} },
    globalStorageUri: uri("/fixture/extension-storage"),
  };
  await module.exports.activate(extensionContext);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 0, "public extension must not discover before trust");
  workspace.isTrusted = true;
  for (const listener of trustListeners) listener();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 1, "public extension must discover existing Vue files after trust");
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [["typescript.native-preview.discoverContentMappers", { uris: [{ scheme: "file", fsPath: "/fixture/App.vue", path: "/fixture/App.vue" }], extensions: [".vue"] }]]);
  for (const subscription of extensionContext.subscriptions) subscription.dispose();
  await module.exports.deactivate();
  return { calls: calls.length, trustListeners: trustListeners.size, restrictedModeObserved: logs.some((line) => line.includes("Restricted Mode")) };
}

const report = { schema: "vize.qa.editor-public-consumer", version: 3, producerBoundary: "controlled projection; public resolver host, navigation module, and extension bundle executed; native image qualification excluded", host: { file: hostFile, sha256: sha256(hostFile) }, plugin: { file: pluginFile, sha256: sha256(pluginFile) }, bundle: { file: bundleFile, sha256: sha256(bundleFile) }, results: {} };
for (const [name, check] of [["conditionalNavigation", checkNavigation], ["linkedPathIdentity", checkLinkedPathIdentity], ["trustDiscovery", checkPublishedBundleTrust]]) {
  try { report.results[name] = { passed: true, evidence: await check() }; }
  catch (error) { report.results[name] = { passed: false, message: error.message, stack: error.stack }; }
}
console.log(JSON.stringify(report, null, 2));
if (observation !== "--observe" && Object.values(report.results).some((result) => !result.passed)) process.exitCode = 1;
