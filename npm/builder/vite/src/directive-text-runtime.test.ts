import assert from "node:assert/strict";
import { test } from "node:test";
import { runInThisContext } from "node:vm";

import { compile } from "@vizejs/native";
import * as Vue from "vue";

type HostNode = { text: string; children: HostNode[]; parent: HostNode | null };
const node = (text = ""): HostNode => ({ text, children: [], parent: null });
const text = (value: HostNode): string => value.text + value.children.map(text).join("");
const renderer = Vue.createRenderer<HostNode, HostNode>({
  createElement: () => node(),
  createText: node,
  createComment: () => node(),
  setText(target, value) {
    target.text = String(value);
  },
  setElementText(target, value) {
    // Match DOM textContent coercion, including the reported vnode-array failure.
    target.text = String(value);
    target.children = [];
  },
  patchProp() {},
  parentNode: (target) => target.parent,
  nextSibling: (target) =>
    target.parent?.children[target.parent.children.indexOf(target) + 1] ?? null,
  insert(target, parent, anchor = null) {
    if (target.parent) target.parent.children.splice(target.parent.children.indexOf(target), 1);
    const index = anchor ? parent.children.indexOf(anchor) : parent.children.length;
    parent.children.splice(index, 0, target);
    target.parent = parent;
  },
  remove(target) {
    if (target.parent) target.parent.children.splice(target.parent.children.indexOf(target), 1);
    target.parent = null;
  },
});

const cases = [
  {
    name: "reported root",
    template: '<div v-tooltip="label">\n  {{ label }}\n</div>',
    prefix: "",
    suffix: "",
  },
  {
    name: "compound root",
    template: '<div v-tooltip="label">label: {{ label }}!</div>',
    prefix: "label: ",
    suffix: "!",
  },
  {
    name: "nested",
    template: '<main><div v-tooltip="label">{{ label }}</div></main>',
    prefix: "",
    suffix: "",
  },
  {
    name: "branch",
    template: '<div v-if="ok" v-tooltip="label">{{ label }}</div>',
    prefix: "",
    suffix: "",
  },
  {
    name: "loop",
    template: '<div v-for="id in ids" :key="id" v-tooltip="label">{{ label }}</div>',
    prefix: "",
    suffix: "",
  },
  {
    name: "mixed children",
    template: '<div v-tooltip="label">{{ label }}<b>!</b></div>',
    prefix: "",
    suffix: "!",
  },
  {
    name: "memo",
    template: '<div v-memo="[label]" v-tooltip="label">{{ label }}</div>',
    prefix: "",
    suffix: "",
  },
];

for (const fixture of cases) {
  void test(`#14811 ${fixture.name}: directive text updates agree with Vue`, async () => {
    const result = compile(fixture.template, { mode: "function", prefixIdentifiers: true });
    const render = runInThisContext(
      `(function (Vue) {\n${result.preamble}\n${result.code}\nreturn render\n})`,
    )(Vue);
    const observed = [];
    for (const renderFunction of [
      Vue.compile(fixture.template, { prefixIdentifiers: true }),
      render,
    ]) {
      const label = Vue.ref("first");
      const root = node();
      const hooks: string[] = [];
      const app = renderer.createApp({
        setup: () => ({ label, ok: true, ids: [1] }),
        render: renderFunction,
      });
      app.directive("tooltip", {
        mounted: (_element, binding) => hooks.push(`mount:${binding.value}`),
        updated: (_element, binding) => hooks.push(`update:${binding.value}`),
      });
      app.config.warnHandler = (message) => {
        throw new Error(message);
      };
      try {
        app.mount(root);
        const initial = text(root);
        assert.equal(initial, fixture.prefix + "first" + fixture.suffix);
        label.value = "second";
        await Vue.nextTick();
        const updated = text(root);
        assert.equal(updated, fixture.prefix + "second" + fixture.suffix);
        assert.deepEqual(hooks, ["mount:first", "update:second"]);
        observed.push({ initial, updated, hooks });
      } finally {
        app.unmount();
      }
    }
    assert.deepEqual(observed[1], observed[0]);
  });
}
