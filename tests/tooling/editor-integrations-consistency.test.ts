import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function readJson<T>(relativePath: string): T {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf-8")) as T;
}

function readText(relativePath: string): string {
  return fs.readFileSync(path.join(root, relativePath), "utf-8");
}

type VscodeManifest = {
  contributes?: {
    grammars?: Array<{
      embeddedLanguages?: Record<string, string>;
      language?: string;
      path?: string;
      scopeName?: string;
    }>;
    languages?: Array<{ id?: string; aliases?: string[]; extensions?: string[] }>;
  };
};

// VS Code stores per-language display name as aliases[0] and exposes the file
// associations as `extensions` (leading dot); Zed stores the display name as a
// key in `language_ids` and the associations as `path_suffixes` (no leading
// dot). This reconciles both stores so the two editors agree on the identity of
// each Vue language, instead of re-checking either side's literal fields (those
// are already covered in editor-integrations.test.ts).
test("VS Code and Zed agree on language ids, display names, and extensions", () => {
  const vscode = readJson<VscodeManifest>("language_tools/editors/vscode/package.json");
  const zedExtension = readText("language_tools/editors/zed/extension.toml");
  const zedArtConfig = readText("language_tools/editors/zed/languages/art-vue/config.toml");
  const zedVueConfig = readText("language_tools/editors/zed/languages/vue/config.toml");

  const vscodeLanguages = new Map(
    (vscode.contributes?.languages ?? []).map((language) => [language.id, language]),
  );

  // art-vue identity parity: VS Code id/alias/extension vs Zed id-map/path_suffix.
  const vscodeArt = vscodeLanguages.get("art-vue");
  assert.ok(vscodeArt, "vscode should declare the art-vue language");
  assert.ok(
    vscodeArt.aliases?.includes("Art Vue"),
    "vscode art-vue should expose the 'Art Vue' display alias",
  );
  assert.deepEqual(vscodeArt.extensions, [".art.vue"]);

  // Zed maps the display name 'Art Vue' to the id 'art-vue'.
  assert.match(zedExtension, /^"Art Vue" = "art-vue"$/m);
  // The VS Code `.art.vue` association equals the Zed `art.vue` suffix (Zed
  // omits the leading dot), so they describe the same file pattern.
  assert.equal(vscodeArt.extensions?.[0], ".art.vue");
  assert.match(zedArtConfig, /^path_suffixes = \["art\.vue"\]$/m);
  assert.equal(`.${"art.vue"}`, vscodeArt.extensions?.[0]);

  // Vue identity: VS Code keeps the "Vue" alias; Zed uses the "Vue.js" display name.
  const vscodeVue = vscodeLanguages.get("vue");
  assert.ok(vscodeVue, "vscode should declare the vue language");
  assert.ok(vscodeVue.aliases?.includes("Vue"), "vscode vue should expose the 'Vue' display alias");
  assert.deepEqual(vscodeVue.extensions, [".vue"]);
  assert.match(zedExtension, /^"Vue.js" = "vue"$/m);
  assert.match(zedVueConfig, /^name = "Vue\.js"$/m);
  assert.match(zedVueConfig, /^path_suffixes = \["vue"\]$/m);
  assert.equal(`.${"vue"}`, vscodeVue.extensions?.[0]);

  // Zed formats art-vue with the shared Vue prettier parser, keeping formatting
  // behavior consistent with the VS Code extension's Vue handling.
  assert.match(zedArtConfig, /^prettier_parser_name = "vue"$/m);
});

// The Vue TextMate grammar embeds sub-languages by `include`-ing their root
// scope (source.* / text.*). An include does not put that root scope on the
// tokens: VS Code resolves the language at a position from the scopes a rule
// assigns (`name` / `contentName`), looked up in the grammar contribution's
// embeddedLanguages map. So each embedding rule must assign a scope of its own
// and the map must name that scope; the minimum agreed embed set is reconciled
// across BOTH. vscode-embedded-languages.test.ts checks the resolved language.
test("scopeName / TextMate embed scopes align with declared embeddedLanguages", () => {
  const vscode = readJson<VscodeManifest>("language_tools/editors/vscode/package.json");
  const vueGrammarContribution = (vscode.contributes?.grammars ?? []).find(
    (grammar) => grammar.language === "vue",
  );
  assert.ok(vueGrammarContribution, "vscode should contribute a vue grammar");
  assert.equal(vueGrammarContribution.scopeName, "source.vue");

  const grammar = readJson<unknown>("language_tools/editors/vscode/syntaxes/vue.tmLanguage.json");
  // Scope assigned by each embedding rule -> the sub-grammars that rule includes.
  const embeddedIncludes = new Map<string, string[]>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    if (node != null && typeof node === "object") {
      const record = node as Record<string, unknown>;
      if (typeof record.contentName === "string" && Array.isArray(record.patterns)) {
        const includes = record.patterns
          .map((pattern: { include?: unknown }) => pattern.include)
          // Strip any `#fragment` so `source.ts#expression` counts as `source.ts`.
          .filter((include) => typeof include === "string" && /^(?:source|text)\./.test(include))
          .map((include) => String(include).split("#")[0]);
        embeddedIncludes.set(record.contentName, includes);
      }
      for (const value of Object.values(record)) walk(value);
    }
  };
  walk(grammar);

  const embeddedLanguages = vueGrammarContribution.embeddedLanguages ?? {};
  const requiredEmbeds = [
    ["meta.embedded.block.typescript", "source.ts", "typescript"],
    ["meta.embedded.block.tsx", "source.tsx", "typescriptreact"],
    ["meta.embedded.block.scss", "source.css.scss", "scss"],
    ["meta.embedded.block.json", "source.json", "json"],
    ["meta.embedded.block.pug", "text.pug", "jade"],
    ["meta.embedded.block.graphql", "source.graphql", "graphql"],
  ];

  // Every required sub-grammar is included by a rule that assigns a scope of its
  // own AND that scope has a declared editor language mapping.
  assert.deepEqual(
    requiredEmbeds.map(([scope, include]) => [
      scope,
      embeddedIncludes.get(scope)?.includes(include),
      embeddedLanguages[scope],
    ]),
    requiredEmbeds.map(([scope, , language]) => [scope, true, language]),
  );
});
