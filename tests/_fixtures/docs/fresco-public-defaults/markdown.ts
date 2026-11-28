import assert from "node:assert/strict";

import {
  Markdown,
  type MarkdownBlock,
  type MarkdownBlockProvider,
  type MarkdownProps,
  type MarkdownRenderOptions,
} from "@vizejs/fresco/components";
import { findNodes, renderTui, type FrescoFrameSnapshot } from "@vizejs/fresco/testing";
import { getCurrentInstance, h, nextTick } from "vue";

type MarkdownFrame = FrescoFrameSnapshot & { spanNodeIds: number[] };

async function render(props: MarkdownProps, warnings: string[]): Promise<MarkdownFrame> {
  const mounted = renderTui({
    setup() {
      const instance = getCurrentInstance();
      assert.ok(instance);
      instance.appContext.config.warnHandler = (message) => warnings.push(`Markdown: ${message}`);
      return () => h(Markdown, props);
    },
  });
  try {
    await nextTick();
    const frame = mounted.captureFrame();
    const hosts = findNodes(mounted.root, () => true);
    assert.equal(hosts.length, frame.protocolNodes.length);
    const spanNodeIds: number[] = [];
    // Vue's v-for anchors are real empty text nodes; keep them in the full frame and verify them.
    for (const [index, host] of hosts.entries()) {
      const node = frame.protocolNodes[index];
      assert.ok(node);
      assert.equal(node.nodeType, host.type);
      if (node.nodeType !== "text") continue;
      if (Object.hasOwn(host.props, "text")) {
        assert.equal(node.text, host.props.text);
        spanNodeIds.push(node.id);
      } else {
        assert.equal(node.text, "", "Unbound text nodes must be empty structural anchors");
        assert.equal(node.appearance, undefined);
        assert.equal(node.style, undefined);
        assert.equal(node.border, undefined);
      }
    }
    return { ...frame, spanNodeIds };
  } finally {
    mounted.unmount();
  }
}

function textProjection(frame: MarkdownFrame) {
  return frame.protocolNodes
    .filter((node) => node.nodeType === "text" && frame.spanNodeIds.includes(node.id))
    .map((node) => ({ text: node.text, appearance: node.appearance }));
}

function optionEvidence(options: Readonly<MarkdownRenderOptions>, headingFg: string) {
  assert.deepEqual(Object.keys(options).sort(), [
    "codeFg",
    "headingFg",
    "linkFg",
    "providers",
    "quoteFg",
  ]);
  const values = {
    headingFg: options.headingFg,
    linkFg: options.linkFg,
    quoteFg: options.quoteFg,
    codeFg: options.codeFg,
  };
  assert.deepEqual(values, { headingFg, linkFg: undefined, quoteFg: undefined, codeFg: undefined });
  return { keys: Object.keys(options).sort(), headingFg, providers: options.providers?.length };
}

/** Exercise the real public Markdown SFC, built-in rendering, provider ordering, and full replacement. */
export async function observeMarkdown(warnings: string[]) {
  const colors = await render(
    {
      source:
        "# Heading\n\n> Quote\n\n[Link](https://example.test) and `Inline`\n\n```ts\nFenced\n```",
      headingFg: "cyan",
      linkFg: "blue",
      quoteFg: "yellow",
      codeFg: "green",
    },
    warnings,
  );
  assert.equal(
    colors.output,
    "# Heading\n│ Quote\nLink (https://example.test) and Inline\nts\n│ Fenced",
  );
  assert.deepEqual(textProjection(colors), [
    { text: "# ", appearance: { fg: "cyan", dim: true } },
    { text: "Heading", appearance: { fg: "cyan", bold: true } },
    { text: "│ ", appearance: { fg: "yellow", dim: true } },
    { text: "Quote", appearance: undefined },
    { text: "Link", appearance: { fg: "blue", underline: true } },
    { text: " (https://example.test)", appearance: { dim: true } },
    { text: " and ", appearance: undefined },
    { text: "Inline", appearance: { fg: "green" } },
    { text: "ts", appearance: { fg: "green", dim: true } },
    { text: "│ ", appearance: { fg: "green", dim: true } },
    { text: "Fenced", appearance: { fg: "green" } },
  ]);
  const providerCalls: string[] = [];
  const providerOptions: ReturnType<typeof optionEvidence>[] = [];
  const providers: readonly MarkdownBlockProvider[] = Object.freeze([
    {
      render(block: Readonly<MarkdownBlock>, options: Readonly<MarkdownRenderOptions>) {
        assert.equal(options.providers, providers);
        providerOptions.push(optionEvidence(options, "cyan"));
        providerCalls.push(`first:${block.type}:${block.line}`);
        if (block.type === "quote") {
          assert.deepEqual(block, { type: "quote", line: 3, content: "Quote" });
          return Object.freeze([
            Object.freeze({
              key: "provided",
              spans: Object.freeze([Object.freeze({ text: "Provided quote", fg: "magenta" })]),
            }),
          ]);
        }
        if (block.type === "paragraph" && block.content === "Suppress") return Object.freeze([]);
        return undefined;
      },
    },
    {
      render(block: Readonly<MarkdownBlock>, options: Readonly<MarkdownRenderOptions>) {
        assert.equal(options.providers, providers);
        providerOptions.push(optionEvidence(options, "cyan"));
        providerCalls.push(`second:${block.type}:${block.line}`);
        return undefined;
      },
    },
  ]);
  const delegated = await render(
    { source: "# Builtin\n\n> Quote\n\nSuppress\n\nTail", headingFg: "cyan", providers },
    warnings,
  );
  assert.deepEqual(providerCalls, [
    "first:heading:1",
    "second:heading:1",
    "first:quote:3",
    "first:paragraph:5",
    "first:paragraph:7",
    "second:paragraph:7",
  ]);
  assert.equal(delegated.output, "# Builtin\nProvided quote\nTail");
  assert.deepEqual(textProjection(delegated), [
    { text: "# ", appearance: { fg: "cyan", dim: true } },
    { text: "Builtin", appearance: { fg: "cyan", bold: true } },
    { text: "Provided quote", appearance: { fg: "magenta" } },
    { text: "Tail", appearance: undefined },
  ]);
  let bypassedProviderCalls = 0;
  const replacementCalls: { source: string; options: ReturnType<typeof optionEvidence> }[] = [];
  const bypassed: readonly MarkdownBlockProvider[] = Object.freeze([
    {
      render() {
        bypassedProviderCalls++;
        return undefined;
      },
    },
  ]);
  const replacement = await render(
    {
      source: "not **built-in**\n\n> Quote",
      headingFg: "yellow",
      providers: bypassed,
      renderer: {
        render(source: string, options: Readonly<MarkdownRenderOptions>) {
          assert.equal(options.providers, bypassed);
          replacementCalls.push({ source, options: optionEvidence(options, "yellow") });
          return Object.freeze([
            Object.freeze({
              key: "replacement",
              spans: Object.freeze([
                Object.freeze({ text: "Replacement ✓", fg: "red", bold: true }),
              ]),
            }),
          ]);
        },
      },
    },
    warnings,
  );
  assert.equal(bypassedProviderCalls, 0);
  assert.equal(replacementCalls.length, 1);
  assert.equal(replacementCalls[0]?.source, "not **built-in**\n\n> Quote");
  assert.equal(replacement.output, "Replacement ✓");
  assert.deepEqual(textProjection(replacement), [
    { text: "Replacement ✓", appearance: { fg: "red", bold: true } },
  ]);
  return [
    { scenario: "colors", frame: colors },
    { scenario: "providers", frame: delegated, providerCalls, providerOptions },
    { scenario: "replacement", frame: replacement, replacementCalls, bypassedProviderCalls },
  ];
}
