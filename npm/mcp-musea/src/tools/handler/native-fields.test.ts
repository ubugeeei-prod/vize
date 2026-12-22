import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";

import type { ArtInfo, NativeBinding, ServerContext } from "../../types.ts";
import { handleToolCall } from "./index.ts";

type Call = unknown[];

/** Answers with the keys of the native addon and refuses what the addon refuses. */
function nativeAddon(calls: Record<string, Call[]>): NativeBinding {
  const seen = (name: string, args: Call) => (calls[name] ??= []).push(args);
  return {
    parseArt: () => ({
      filename: "Probe.art.vue",
      metadata: { title: "Probe", tags: [], status: "ready" },
      variants: [
        { name: "Plain", template: "<Probe />", isDefault: false, skipVrt: true },
        { name: "Main", template: '<Probe label="a" />', isDefault: true, skipVrt: false },
      ],
      hasScriptSetup: true,
      hasScript: false,
      styleCount: 1,
    }),
    artToCsf: () => ({ code: "", filename: "Probe.stories.ts" }),
    generateArtDoc: (...args) => {
      seen("generateArtDoc", args);
      return { markdown: "# Probe\n", filename: "Probe.md", title: "Probe", variantCount: 2 };
    },
    generateArtCatalog: (...args) => {
      seen("generateArtCatalog", args);
      return {
        markdown: "# Catalog\n",
        filename: "catalog.md",
        componentCount: 1,
        categories: [],
        tags: [],
      };
    },
    // The one answer of the addon that is not in camel case.
    analyzeSfc: () => ({
      props: [{ name: "label", type: "string", required: false, default_value: "a" }],
      emits: [],
    }),
    generateVariants: (...args) => {
      seen("generateVariants", args);
      for (const prop of args[1])
        if (!("propType" in prop)) throw new Error("Missing field `propType`");
      return {
        variants: [{ name: "Default", isDefault: true, props: { label: "a" } }],
        artFileContent: "<art></art>\n",
        componentName: "Probe",
      };
    },
    parseDesignTokensFromPath: () => [],
    flattenDesignTokenCategories: () => [],
    generateDesignTokensMarkdown: () => "",
  };
}

function project(t: TestContext) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "musea-mcp-native-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const art = path.join(root, "Probe.art.vue");
  fs.writeFileSync(art, "");
  fs.writeFileSync(path.join(root, "Probe.vue"), "");
  const calls: Record<string, Call[]> = {};
  const binding = nativeAddon(calls);
  const info: ArtInfo = {
    path: art,
    title: "Probe",
    tags: [],
    status: "ready",
    variantCount: 2,
    variantNames: ["Plain", "Main"],
    defaultVariant: "Main",
  };
  const context: ServerContext = {
    projectRoot: root,
    loadNative: () => binding,
    scanArtFiles: async () => new Map([[art, info]]),
    resolveTokensPath: async () => null,
  };
  const call = async (name: string, args: Record<string, unknown>) => {
    const { content } = await handleToolCall(context, name, args);
    return JSON.parse((content[0] as { text: string }).text) as Record<string, unknown>;
  };
  return { call, calls };
}

test("generate_variants hands the addon each prop and returns what it writes", async (t) => {
  const { call, calls } = project(t);
  const answer = await call("generate_variants", {
    componentPath: "Probe.vue",
    maxVariants: 3,
    includeDefault: true,
    includeBooleanToggles: false,
    includeEnumVariants: false,
  });
  assert.deepEqual(answer, {
    componentPath: "Probe.vue",
    componentName: "Probe",
    artFileContent: "<art></art>\n",
    variants: [{ name: "Default", isDefault: true, props: { label: "a" } }],
  });
  assert.deepEqual(calls.generateVariants, [
    [
      "./Probe.vue",
      [{ name: "label", propType: "string", required: false, defaultValue: "a" }],
      {
        maxVariants: 3,
        includeDefault: true,
        includeBooleanToggles: false,
        includeEnumVariants: false,
      },
    ],
  ]);
});

test("docs and catalog options reach the addon and their counts reach the client", async (t) => {
  const { call, calls } = project(t);
  const options = { includeSource: true, includeTemplates: true };
  const docs = await call("generate_docs", { path: "Probe.art.vue", ...options });
  assert.equal(docs.variantCount, 2);
  const catalog = await call("generate_catalog", options);
  assert.equal(catalog.componentCount, 1);
  const passed = [...calls.generateArtDoc!, ...calls.generateArtCatalog!].map((args) =>
    args.at(-1),
  );
  assert.ok(passed.length >= 2);
  for (const given of passed) assert.deepEqual(given, { ...options, includeMetadata: true });
});

test("docs and catalog omit source and templates by default", async (t) => {
  const { call, calls } = project(t);
  await call("generate_docs", { path: "Probe.art.vue" });
  await call("generate_catalog", {});
  const options = { includeSource: false, includeTemplates: false, includeMetadata: true };
  assert.deepEqual(calls.generateArtDoc?.map((args) => args.at(-1)), [options]);
  assert.deepEqual(calls.generateArtCatalog?.map((args) => args.at(-1)), [options]);
});

test("get_component names the default variant and the ones without screenshots", async (t) => {
  const { call } = project(t);
  const component = await call("get_component", { path: "Probe.art.vue" });
  assert.equal(component.defaultVariant, "Main");
  assert.deepEqual(component.variants, [
    { name: "Plain", template: "<Probe />", isDefault: false, skipVrt: true },
    { name: "Main", template: '<Probe label="a" />', isDefault: true, skipVrt: false },
  ]);
});
