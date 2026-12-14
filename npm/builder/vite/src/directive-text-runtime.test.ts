import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

const inputs = new URL(
  "../../../../tests/_fixtures/differential/compiler/directive-text-update-14811/",
  import.meta.url,
);
const cases = JSON.parse(readFileSync(new URL("runtime-inputs.json", inputs), "utf8")) as {
  name: string;
  template: string;
  prefix: string;
  suffix: string;
}[];
assert.equal(cases.length, 7);
assert.ok(readFileSync(new URL("App.vue.txt", inputs), "utf8").includes(cases[0]!.template));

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

async function observeStaticDirective(render: Vue.RenderFunction, nested: boolean, bound: boolean) {
  const tick = Vue.ref(0);
  const value = Vue.ref("first");
  const root = node();
  const hooks: unknown[][] = [];
  const app = renderer.createApp({ setup: () => ({ tick, value }), render });
  app.directive("focus", {
    mounted: (element, binding) =>
      hooks.push(["mount", binding.value, binding.oldValue, text(element)]),
    updated: (element, binding) =>
      hooks.push(["update", binding.value, binding.oldValue, text(element)]),
  });
  app.config.warnHandler = (message) => {
    throw new Error(message);
  };
  try {
    const instance = app.mount(root);
    assert.equal(text(root), nested ? "0content" : "content");
    if (nested) tick.value++;
    else instance.$forceUpdate();
    if (bound) value.value = "second";
    await Vue.nextTick();
    assert.equal(text(root), nested ? "1content" : "content");
    return hooks;
  } finally {
    app.unmount();
  }
}

for (const [name, template, nested, bound] of [
  ["root", "<div v-focus>content</div>", false, false],
  ["nested", "<section><span>{{ tick }}</span><div v-focus>content</div></section>", true, false],
  [
    "changing binding",
    '<section><span>{{ tick }}</span><div v-focus="value">content</div></section>',
    true,
    true,
  ],
] as const) {
  void test(`#14827 static directive ${name}: retain text and update hooks`, async () => {
    const result = compile(template, { mode: "function", prefixIdentifiers: true });
    assert.ok(result.code.includes(', "content", 512 /* NEED_PATCH */'));
    const evaluate = (code: string): Vue.RenderFunction =>
      runInThisContext(`(function (Vue) {\n${result.preamble}\n${code}\nreturn render\n})`)(Vue);
    const expected = [
      ["mount", bound ? "first" : undefined, undefined, "content"],
      ["update", bound ? "second" : undefined, bound ? "first" : undefined, "content"],
    ];
    assert.deepEqual(await observeStaticDirective(evaluate(result.code), nested, bound), expected);
    const reference = Vue.compile(template, { prefixIdentifiers: true });
    assert.deepEqual(await observeStaticDirective(reference, nested, bound), expected);
    if (nested) {
      const withoutFlag = evaluate(result.code.replace(", 512 /* NEED_PATCH */", ""));
      // The direct string child still renders, but block updates must visit its directive.
      assert.deepEqual(await observeStaticDirective(withoutFlag, nested, bound), [expected[0]]);
    }
  });
}
