import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { Script } from "node:vm";

import { buildDocsBackgroundScript, SCRIPT_BASENAMES } from "../../docs/theme/background.ts";
import { renderReferenceDocs } from "../../ui/core/scripts/generate-reference-docs.ts";
import { repoRoot } from "./_helpers/tool-commands.ts";

type LocaleStrings = {
  labels: Record<string, string>;
  ui: { groups: Record<string, string> } & Record<string, unknown>;
};

type Sitemap = {
  blogNavigationPaths: string[];
  hiddenPathPatterns: RegExp[];
  navGroups: Array<{
    key: string;
    paths: string[];
    pathsByLocale?: Record<string, string[]>;
    sections?: Array<{ page: string; paths?: string[]; extraPaths?: string[] }>;
  }>;
  supportedLocales: Array<{ code: string; name: string }>;
};

const themeDir = path.join(repoRoot, "docs/theme");
const contentDir = path.join(repoRoot, "docs/content");

// The docs site ships no module loader: `background.ts` concatenates these
// files into one inline script and they hand data to each other through
// globals. Importing them in the same order is how this file reads them.
for (const basename of SCRIPT_BASENAMES) {
  if (basename.startsWith("i18n/")) {
    await import(path.join(themeDir, `${basename}.js`));
  }
}

const sitemap = (globalThis as { __vizeDocsSitemap?: Sitemap }).__vizeDocsSitemap!;
const locales = (globalThis as { __vizeDocsLocales?: Record<string, LocaleStrings> })
  .__vizeDocsLocales!;
const localeCodes = sitemap.supportedLocales.map(({ code }) => code);

void test("the shipped locale module parses before navigation and tolerates a headerless root", () => {
  const source = fs.readFileSync(path.join(themeDir, "i18n/locale-switcher.js"), "utf8");
  const navigation = fs.readFileSync(path.join(themeDir, "i18n/navigation.js"), "utf8");
  const script = buildDocsBackgroundScript(themeDir);
  assert(script.includes(source), "the whole authored locale module ships inline");
  assert(script.indexOf(source) < script.indexOf(navigation), "locale module precedes its caller");
  assert.doesNotThrow(() => new Script(script), "the whole shipped script parses");
  const module = (
    globalThis as { __vizeDocsLocaleSwitcher?: { install: (...args: unknown[]) => void } }
  ).__vizeDocsLocaleSwitcher;
  assert(module, "the actual ordered module import installed its public hook");
  const selectors: string[] = [];
  const root = {
    querySelector: (selector: string) => {
      selectors.push(selector);
      return null;
    },
  };
  const options = {
    locale: "en",
    language: "Language",
    supportedLocales: [],
    pagePath: () => {
      throw new Error("headerless path must not execute");
    },
  };
  module.install(root, options);
  module.install(root, options);
  assert.deepEqual(selectors, [".header-actions", ".header-actions"]);
});

void test("locale render controls import without starting browser or native transforms", async () => {
  const isolated = fs.mkdtempSync(path.join(os.tmpdir(), "vize-docs-locale-import-"));
  try {
    for (const basename of [
      "locale-control-render",
      "locale-render-assertions",
      "locale-responsive-assertions",
      "theme-render-assertions",
      "letter-case-render-assertions",
      "visual-theme-render-assertions",
    ]) {
      fs.copyFileSync(
        path.join(repoRoot, `docs/scripts/${basename}.ts`),
        path.join(isolated, `${basename}.ts`),
      );
    }
    const module = await import(
      pathToFileURL(path.join(isolated, "locale-control-render.ts")).href
    );
    assert.equal(typeof module.verifyLocaleRenderControls, "function");
  } finally {
    fs.rmSync(isolated, { recursive: true, force: true });
  }
});

void test("importing theme assertions does not resolve or execute native annotation transforms", async () => {
  const isolated = fs.mkdtempSync(path.join(os.tmpdir(), "vize-docs-theme-import-"));
  try {
    const file = path.join(isolated, "theme-render-assertions.ts");
    fs.copyFileSync(path.join(repoRoot, "docs/scripts/theme-render-assertions.ts"), file);
    fs.copyFileSync(
      path.join(repoRoot, "docs/scripts/letter-case-render-assertions.ts"),
      path.join(isolated, "letter-case-render-assertions.ts"),
    );
    fs.copyFileSync(
      path.join(repoRoot, "docs/scripts/visual-theme-render-assertions.ts"),
      path.join(isolated, "visual-theme-render-assertions.ts"),
    );
    const module = await import(pathToFileURL(file).href);
    assert.equal(typeof module.verifyThemeReadability, "function");
    assert.equal(typeof module.verifySidebarMotion, "function");
  } finally {
    fs.rmSync(isolated, { recursive: true, force: true });
  }
});

/** The `{ code, name }` pairs `docs/vite.config.ts` builds the site for. */
function configuredLocales(): Array<{ code: string; name: string }> {
  const viteConfig = fs.readFileSync(path.join(repoRoot, "docs/vite.config.ts"), "utf8");
  const block = /locales:\s*\[(?<entries>[^\]]*)\]/u.exec(viteConfig)?.groups?.entries;
  assert.ok(block, "docs/vite.config.ts must declare an i18n locales array");
  return [
    ...block.matchAll(/\{\s*code:\s*"(?<code>[^"]+)"\s*,\s*name:\s*"(?<name>[^"]+)"\s*\}/gu),
  ].map(({ groups }) => ({ code: groups!.code, name: groups!.name }));
}

/** Pages written at docs build time by `generate-reference-docs.ts` (not committed). */
const generatedPages = new Set(renderReferenceDocs().keys());

function hasContentPage(locale: string, navPath: string): boolean {
  const generatedPrefix = locale === "en" ? "" : `${locale}/`;
  const generated = navPath.slice(1);
  if (
    generatedPages.has(`${generatedPrefix}${generated}.md`) ||
    generatedPages.has(`${generatedPrefix}${generated}/index.md`)
  ) {
    return true;
  }
  const localeDir = locale === "en" ? contentDir : path.join(contentDir, locale);
  if (navPath === "/") {
    return fs.existsSync(path.join(localeDir, "index.md"));
  }
  const relative = navPath.slice(1);
  return (
    fs.existsSync(path.join(localeDir, `${relative}.md`)) ||
    fs.existsSync(path.join(localeDir, relative, "index.md"))
  );
}

void test("theme scripts load the sitemap and every locale before navigation", () => {
  assert.deepEqual(SCRIPT_BASENAMES, [
    "vein",
    "i18n/sitemap",
    "i18n/locales/en",
    "i18n/locales/ja",
    "i18n/locales/zh-CN",
    "i18n/locales/pt-BR",
    "i18n/locales/fr",
    "i18n/locale-switcher",
    "i18n/navigation",
    "syntax-highlight-languages",
    "syntax-highlight-core",
    "syntax-highlight",
    "command-variants",
    "command-tabs",
  ]);

  // A locale file that exists but is never concatenated would leave the
  // sidebar untranslated in the browser while every unit test still passed.
  assert.deepEqual(
    fs.readdirSync(path.join(themeDir, "i18n/locales")).sort(),
    localeCodes.map((code) => `${code}.js`).sort(),
  );
  assert.deepEqual(
    SCRIPT_BASENAMES.filter((basename) => basename.startsWith("i18n/locales/")),
    localeCodes.map((code) => `i18n/locales/${code}`),
  );
});

void test("the sitemap ships the locales the docs site is built for", () => {
  assert.deepEqual(sitemap.supportedLocales, [
    { code: "en", name: "English" },
    { code: "ja", name: "日本語" },
    { code: "zh-CN", name: "简体中文" },
    { code: "pt-BR", name: "Português" },
    { code: "fr", name: "Français" },
  ]);
  assert.deepEqual(Object.keys(locales), localeCodes);

  // The whole list, both directions: a locale the theme knows about but the
  // site is not built for is as broken as the reverse.
  assert.deepEqual(configuredLocales(), sitemap.supportedLocales);
});

void test("the sidebar groups the pages the site actually publishes", () => {
  // Product sections, then the rule reference, then the project itself.
  assert.deepEqual(
    sitemap.navGroups.map((group) => group.key),
    [
      "start",
      "linter",
      "formatter",
      "typeChecker",
      "editor",
      "compiler",
      "configuration",
      "components",
      "tools",
      "rules",
      "architecture",
      "blog",
    ],
  );
  assert.deepEqual(sitemap.navGroups.at(-1)?.paths, sitemap.blogNavigationPaths);
  assert.deepEqual(sitemap.blogNavigationPaths, ["/blog", "/blog/notes", "/blog/releases"]);

  const compiler = sitemap.navGroups.find((group) => group.key === "compiler")!;
  const compilerPaths = [
    "/guide/vite-plugin",
    "/integrations/nuxt",
    "/integrations/void",
    "/guide/unplugin",
    "/guide/jsx",
    "/guide/jsx-babel-compat",
    "/guide/compiler-inspector",
    "/guide/wasm",
  ];
  assert.deepEqual(compiler.paths, compilerPaths);
  const authoredCompilerPaths = [
    "/guide/vite-plugin",
    "/integrations/nuxt",
    "/integrations/void",
    "/guide/unplugin",
    "/guide/bun",
    "/guide/jsx",
    "/guide/jsx-babel-compat",
    "/guide/vapor",
    "/guide/compiler-inspector",
    "/guide/wasm",
    "/guide/jsr",
  ];
  assert.deepEqual(compiler.pathsByLocale, {
    en: authoredCompilerPaths,
    ja: authoredCompilerPaths,
  });

  // The option references are listed in every locale, not hidden behind the
  // Configuration page.
  const configuration = sitemap.navGroups.find((group) => group.key === "configuration")!;
  assert.deepEqual(configuration.paths, [
    "/guide/configuration",
    "/guide/configuration-reference",
    "/guide/compiler-configuration-reference",
  ]);

  const start = sitemap.navGroups.find((group) => group.key === "start")!;
  assert.deepEqual(start.paths, [
    "/",
    "/getting-started",
    "/philosophy",
    "/guide/workflows",
    "/guide/troubleshooting",
  ]);
  const authoredStartPaths = [
    "/",
    "/getting-started",
    "/philosophy",
    "/guide/init",
    "/guide/vite-plus",
    "/guide/workflows",
    "/guide/turborepo",
    "/guide/migration",
    "/guide/tool-integrations",
    "/guide/troubleshooting",
  ];
  assert.deepEqual(start.pathsByLocale, { en: authoredStartPaths, ja: authoredStartPaths });
  // Every common path remains mandatory in all five locales. Authored locale
  // overrides must retain those paths and publish every additional entry.
  for (const group of sitemap.navGroups) {
    for (const [locale, paths] of Object.entries(group.pathsByLocale ?? {})) {
      assert.ok(localeCodes.includes(locale));
      assert.deepEqual(
        group.paths.filter((entry) => !paths.includes(entry)),
        [],
      );
    }
  }
  const commonPaths = sitemap.navGroups.flatMap((group) => group.paths);
  for (const locale of localeCodes) {
    const navPaths = sitemap.navGroups.flatMap(
      (group) => group.pathsByLocale?.[locale] ?? group.paths,
    );
    const missing = [...new Set([...commonPaths, ...navPaths])].filter(
      (navPath) => !hasContentPage(locale, navPath),
    );
    assert.deepEqual(missing, [], `${locale} is missing pages for sidebar entries`);
  }
});

void test("every locale labels every sidebar entry", () => {
  const hidden = (navPath: string) =>
    sitemap.hiddenPathPatterns.some((pattern) => pattern.test(navPath));
  // English remains the fallback. Japanese also authors every dated blog
  // title; the other locales retain the same original fallback policy.
  // The shared entries and each complete authored key list stay order-sensitive.
  const expectedKeys = Object.keys(locales.en.labels).filter((navPath) => !hidden(navPath));

  const groupKeys = sitemap.navGroups.map((group) => group.key);
  for (const locale of localeCodes) {
    const keys = Object.keys(locales[locale].labels);
    const localizedExpected =
      locale === "ja"
        ? [...expectedKeys, ...Object.keys(locales.en.labels).filter(hidden)]
        : expectedKeys;
    assert.deepEqual(locale === "en" ? keys.filter((k) => !hidden(k)) : keys, localizedExpected);
    // Derived from the sitemap, whose own key list is pinned literally above,
    // so a new group forces a heading in every locale. Order-sensitive: these
    // are hand-maintained files and keeping them aligned costs nothing.
    assert.deepEqual(
      Object.keys(locales[locale].ui.groups),
      groupKeys,
      `${locale} must name every sitemap group`,
    );
  }

  const navPaths = sitemap.navGroups.flatMap((group) => [
    ...group.paths,
    ...Object.values(group.pathsByLocale ?? {}).flat(),
    ...(group.sections ?? []).flatMap((section) => [
      section.page,
      ...(section.paths ?? []),
      ...(section.extraPaths ?? []),
    ]),
  ]);
  assert.deepEqual(
    navPaths.filter((navPath) => !(navPath in locales.en.labels)),
    [],
  );
});

void test("the Babel JSX compatibility page is labelled in every locale", () => {
  assert.deepEqual(
    Object.fromEntries(
      localeCodes.map((code) => [code, locales[code].labels["/guide/jsx-babel-compat"]]),
    ),
    {
      en: "Babel JSX compatibility",
      ja: "Babel JSX 互換",
      "zh-CN": "Babel JSX 兼容",
      "pt-BR": "Compatibilidade com Babel JSX",
      fr: "Compatibilité Babel JSX",
    },
  );
});

void test("the docs theme suite passes", () => {
  const result = spawnSync(
    process.execPath,
    ["--test", "docs/theme/navigation.test.js", "docs/theme/background.test.ts"],
    // A nested runner that inherits NODE_TEST_CONTEXT reports to its parent and
    // exits 0 even when a test fails, which would make this assertion vacuous.
    { cwd: repoRoot, encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: undefined } },
  );

  assert.equal(result.status, 0, `${result.stderr}\n${result.stdout}`.trim());
});
