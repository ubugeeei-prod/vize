import assert from "node:assert/strict";

import { h } from "vue";
import { test } from "vitest";

import { Tabs, Tree } from "../index.js";
import { renderTui } from "../testing/index.js";

const cases = [
  { label: "omitted", props: {}, expected: true },
  { label: "explicit undefined", props: { value: undefined }, expected: true },
  { label: "explicit true", props: { value: true }, expected: true },
  { label: "explicit false", props: { value: false }, expected: false },
] as const;

for (const entry of cases) {
  test(`public Tabs preserves its underline default for ${entry.label}`, () => {
    const props = "value" in entry.props ? { underline: entry.props.value } : {};
    const mounted = renderTui(() =>
      h(Tabs<string>, {
        tabs: [{ key: "first", label: "First" }],
        modelValue: "first",
        focused: false,
        ...props,
      }),
    );
    try {
      const active = mounted
        .frameSnapshot()
        .protocolNodes.find((node) => node.nodeType === "text" && node.text === "First");
      assert.ok(active, "the actual public component must render the active tab");
      assert.equal(active.appearance?.underline, entry.expected ? true : undefined);
    } finally {
      mounted.unmount();
    }
  });

  test(`public Tree preserves its branch default for ${entry.label}`, () => {
    const props = "value" in entry.props ? { showLines: entry.props.value } : {};
    const mounted = renderTui(() =>
      h(Tree<string>, {
        data: [{ key: "parent", label: "Parent", children: [{ key: "child", label: "Child" }] }],
        expanded: ["parent"],
        focused: false,
        ...props,
      }),
    );
    try {
      const child = mounted
        .frameSnapshot()
        .protocolNodes.find((node) => node.nodeType === "text" && node.text?.endsWith("• Child"));
      assert.ok(child, "the actual public component must render its expanded child");
      assert.equal(child.text, entry.expected ? "  └─• Child" : "  • Child");
    } finally {
      mounted.unmount();
    }
  });
}
