import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

import { Markdown, type MarkdownBlockProvider } from "@vizejs/fresco/components";
import { findNodes, renderTui } from "@vizejs/fresco/testing";
import { getCurrentInstance, h, nextTick, type Component } from "vue";

const [artifact, output] = process.argv.slice(2);
assert.ok(artifact && output);
const module: unknown = await import(pathToFileURL(artifact).href);
assert.ok(module && typeof module === "object" && !Array.isArray(module));
assert.deepEqual(Object.keys(module).sort(), ["MarkdownExample", "noteProvider"]);
assert.ok("MarkdownExample" in module && "noteProvider" in module);
const example = module.MarkdownExample;
assert.ok(
  typeof example === "function" ||
    (example &&
      typeof example === "object" &&
      (("setup" in example && typeof example.setup === "function") ||
        ("render" in example && typeof example.render === "function"))),
  "The actual Vize bundle must export a Vue component",
);
const provider = module.noteProvider;
assert.ok(
  provider &&
    typeof provider === "object" &&
    "render" in provider &&
    typeof provider.render === "function",
);
const warnings: string[] = [];

async function observe(component: Component, props: Record<string, unknown> = {}) {
  const mounted = renderTui({
    setup() {
      const instance = getCurrentInstance();
      assert.ok(instance);
      instance.appContext.config.warnHandler = (message) => warnings.push(message);
      return () => h(component, props);
    },
  });
  try {
    await nextTick();
    const frame = mounted.captureFrame();
    const hosts = findNodes(mounted.root, () => true);
    assert.equal(hosts.length, frame.protocolNodes.length);
    const spans = [];
    for (const [index, host] of hosts.entries()) {
      const node = frame.protocolNodes[index];
      assert.ok(node);
      assert.equal(node.nodeType, host.type);
      if (node.nodeType !== "text") continue;
      if (Object.hasOwn(host.props, "text")) {
        assert.equal(node.text, host.props.text);
        spans.push({ text: node.text, appearance: node.appearance });
      } else {
        assert.equal(node.text, "");
        assert.equal(node.appearance, undefined);
        assert.equal(node.style, undefined);
        assert.equal(node.border, undefined);
      }
    }
    return { frame, spans };
  } finally {
    mounted.unmount();
  }
}

let builtIn: Awaited<ReturnType<typeof observe>> | undefined;
let extended: Awaited<ReturnType<typeof observe>> | undefined;
let error: unknown;
try {
  builtIn = await observe(example as Component);
  assert.equal(
    builtIn.frame.output,
    "# Build status\n• [x] Typecheck\n• [ ] Publish\nRead the release policy (https://example.test/releases).",
  );
  assert.deepEqual(builtIn.spans, [
    { text: "# ", appearance: { fg: "cyan", dim: true } },
    { text: "Build status", appearance: { fg: "cyan", bold: true } },
    { text: "• ", appearance: { dim: true } },
    { text: "[x] ", appearance: undefined },
    { text: "Typecheck", appearance: undefined },
    { text: "• ", appearance: { dim: true } },
    { text: "[ ] ", appearance: { dim: true } },
    { text: "Publish", appearance: undefined },
    { text: "Read the ", appearance: undefined },
    { text: "release policy", appearance: { fg: "blue", underline: true } },
    { text: " (https://example.test/releases)", appearance: { dim: true } },
    { text: ".", appearance: undefined },
  ]);
  const heading = Object.freeze({ type: "heading", line: 1, level: 1, content: "Built in" });
  const quote = Object.freeze({ type: "quote", line: 3, content: "Build ready." });
  const options = Object.freeze({});
  assert.equal(provider.render(heading, options), undefined);
  assert.deepEqual(provider.render(quote, options), [
    { key: "note-3", spans: [{ text: "NOTE: Build ready.", fg: "yellow", bold: true }] },
  ]);
  extended = await observe(Markdown, {
    source: "# Built in\n\n> Build ready.",
    providers: Object.freeze([provider as MarkdownBlockProvider]),
  });
  assert.equal(extended.frame.output, "# Built in\nNOTE: Build ready.");
  assert.deepEqual(extended.spans, [
    { text: "# ", appearance: { dim: true } },
    { text: "Built in", appearance: { bold: true } },
    { text: "NOTE: Build ready.", appearance: { fg: "yellow", bold: true } },
  ]);
  assert.deepEqual(warnings, []);
} catch (caught: unknown) {
  error = caught instanceof Error ? (caught.stack ?? caught.message) : String(caught);
} finally {
  const nativeAddons = Object.keys(createRequire(import.meta.url).cache).filter((filename) =>
    filename.endsWith(".node"),
  );
  const artifactBytes = readFileSync(artifact);
  writeFileSync(
    output,
    `${JSON.stringify({ scope: "One production client/custom-renderer Vize bundle of the exact displayed SFC/provider, executed in both runtime environments with fresh public Fresco JS renderer/protocol; no development compiler or terminal-painting qualification", nodeEnv: process.env.NODE_ENV, artifact, artifactBytes: artifactBytes.length, artifactSha256: createHash("sha256").update(artifactBytes).digest("hex"), builtIn, extended, warnings, nativeAddons, error }, null, 2)}\n`,
  );
  assert.deepEqual(
    nativeAddons,
    [],
    "The renderer worker must not load compiler or terminal native addons",
  );
}
assert.equal(error, undefined);
