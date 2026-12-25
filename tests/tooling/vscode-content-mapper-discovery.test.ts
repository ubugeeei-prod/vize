import assert from "node:assert/strict";
import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

const source = fs.readFileSync(
  new URL("../../language_tools/editors/vscode/src/content-mapper-discovery.ts", import.meta.url),
  "utf8",
);

function fixture(trusted: boolean) {
  const openListeners = new Set<(document: unknown) => void>();
  const trustListeners = new Set<() => void>();
  const subscriptions: Array<{ dispose(): void }> = [];
  const calls: unknown[][] = [];
  let activations = 0;
  const document = (languageId: string, path: string, scheme = "file") => ({
    languageId,
    uri: { scheme, path },
  });
  const initial = document("vue", "/project/App.vue");
  const workspace = {
    isTrusted: trusted,
    textDocuments: [initial],
    onDidOpenTextDocument(listener: (document: unknown) => void) {
      openListeners.add(listener);
      return { dispose: () => openListeners.delete(listener) };
    },
    onDidGrantWorkspaceTrust(listener: () => void) {
      trustListeners.add(listener);
      return { dispose: () => trustListeners.delete(listener) };
    },
  };
  const context = vm.createContext({
    workspace,
    extensions: {
      getExtension(id: string) {
        assert.equal(id, "TypeScriptTeam.native-preview");
        return {
          async activate() {
            activations++;
          },
        };
      },
    },
    commands: {
      async executeCommand(...args: unknown[]) {
        calls.push(args);
        return [".vue"];
      },
    },
  });
  const body = stripTypeScriptTypes(source, { mode: "transform" })
    .replace(/^import[\s\S]*?;\n/gm, "")
    .replace(/^export /gm, "");
  new vm.Script(body).runInContext(context);
  const control = context as unknown as {
    registerTypeScriptContentMapperDiscovery(context: unknown, output: unknown): void;
  };
  control.registerTypeScriptContentMapperDiscovery({ subscriptions }, { appendLine() {} });
  const settled = () => new Promise<void>((resolve) => setImmediate(resolve));
  return {
    calls,
    initial,
    workspace,
    settled,
    activations: () => activations,
    open(languageId: string, path: string, scheme = "file") {
      const current = document(languageId, path, scheme);
      workspace.textDocuments.push(current);
      for (const listener of openListeners) listener(current);
      return current;
    },
    grantTrust() {
      workspace.isTrusted = true;
      for (const listener of trustListeners) listener();
    },
    dispose() {
      for (const subscription of subscriptions) subscription.dispose();
    },
  };
}

void test("trusted startup discovers existing Vue documents and later file-backed SFCs", async () => {
  const current = fixture(true);
  await current.settled();
  const added = current.open("art-vue", "/project/Art.art.vue");
  current.open("typescript", "/project/main.ts");
  current.open("vue", "Untitled-1", "untitled");
  await current.settled();
  assert.equal(current.activations(), 2);
  assert.deepEqual(JSON.parse(JSON.stringify(current.calls)), [
    [
      "typescript.native-preview.discoverContentMappers",
      {
        uris: [current.initial.uri],
        extensions: [".vue"],
      },
    ],
    [
      "typescript.native-preview.discoverContentMappers",
      {
        uris: [added.uri],
        extensions: [".vue"],
      },
    ],
  ]);
  current.dispose();
});

void test("granting trust discovers the Vue documents already open in Restricted Mode", async () => {
  const current = fixture(false);
  const added = current.open("art-vue", "/project/Art.art.vue");
  current.open("typescript", "/project/main.ts");
  await current.settled();
  assert.equal(current.activations(), 0);
  assert.deepEqual(current.calls, []);

  current.grantTrust();
  await current.settled();
  assert.equal(current.activations(), 1);
  assert.deepEqual(JSON.parse(JSON.stringify(current.calls)), [
    [
      "typescript.native-preview.discoverContentMappers",
      {
        uris: [current.initial.uri, added.uri],
        extensions: [".vue"],
      },
    ],
  ]);
  current.dispose();
});

void test("deactivation disposes pending discovery listeners before a later trust grant", async () => {
  const current = fixture(false);
  current.dispose();
  current.grantTrust();
  current.open("vue", "/project/Later.vue");
  await current.settled();
  assert.equal(current.activations(), 0);
  assert.deepEqual(current.calls, []);
});
