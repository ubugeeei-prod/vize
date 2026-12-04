import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { compileScript, compileStyle, parse } from "@vue/compiler-sfc";
import { Window } from "happy-dom";
import ts from "typescript";
import type { Component } from "vue";

const window = new Window();
// Vue consumes standard DOM types; the test window supplies their implementation.
const document = window.document as unknown as Document;
Object.assign(globalThis, {
  window,
  document,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  SVGElement: window.SVGElement,
  Node: window.Node,
});
const require = createRequire(import.meta.url);
// The DOM must exist before the renderer captures its document.
const { createApp, h, nextTick, reactive } = require("vue") as typeof import("vue");
const source = readFileSync(new URL("./button.vue", import.meta.url), "utf8");
const parsed = parse(source, { filename: "button.vue" });
assert.deepEqual(parsed.errors, []);
const compiled = compileScript(parsed.descriptor, { id: "button", inlineTemplate: true });
const script = ts.transpileModule(compiled.content, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const compiledModule = { exports: {} as { default: Component } };
runInNewContext(
  script,
  { require, module: compiledModule, exports: compiledModule.exports },
  { filename: "button.cjs" },
);
const Button = compiledModule.exports.default;

void test("uses a native non-submitting button and forwards attributes and activation once", () => {
  const container = document.createElement("div");
  document.body.append(container);
  let clicks = 0;
  const app = createApp(() =>
    h(
      Button,
      {
        id: "save",
        class: "custom",
        "aria-label": "Save changes",
        onClick: () => clicks++,
      },
      () => "Save",
    ),
  );
  app.mount(container);
  try {
    const button = container.querySelector("button")!;
    assert.equal(button.type, "button");
    assert.equal(button.id, "save");
    assert.equal(button.textContent, "Save");
    assert.equal(button.getAttribute("aria-label"), "Save changes");
    assert.equal(button.className, "button custom");
    button.click();
    assert.equal(clicks, 1);
  } finally {
    app.unmount();
    container.remove();
  }
});

void test("loading and disabled prevent activation and loading can return to idle", async () => {
  const container = document.createElement("div");
  const state = reactive({ loading: false, disabled: false });
  let clicks = 0;
  const app = createApp(() => h(Button, { ...state, onClick: () => clicks++ }, () => "Save"));
  app.mount(container);
  try {
    const button = container.querySelector("button")!;
    state.loading = true;
    await nextTick();
    assert.equal(button.disabled, true);
    assert.equal(button.getAttribute("aria-busy"), "true");
    assert.equal(button.getAttribute("data-loading"), "");
    button.click();
    assert.equal(clicks, 0);
    state.loading = false;
    state.disabled = true;
    await nextTick();
    assert.equal(button.hasAttribute("aria-busy"), false);
    assert.equal(button.hasAttribute("data-loading"), false);
    button.click();
    assert.equal(clicks, 0);
    state.disabled = false;
    await nextTick();
    button.click();
    assert.equal(clicks, 1);
  } finally {
    app.unmount();
  }
});

void test("the selected submit and reset types retain native form behavior", () => {
  for (const type of ["submit", "reset"] as const) {
    const form = document.createElement("form");
    document.body.append(form);
    let calls = 0;
    form.addEventListener(type, (event) => {
      event.preventDefault();
      calls++;
    });
    const app = createApp(() => h(Button, { type }, () => type));
    app.mount(form);
    try {
      const button = form.querySelector("button")!;
      assert.equal(button.type, type);
      button.click();
      assert.equal(calls, 1);
    } finally {
      app.unmount();
      form.remove();
    }
  }
});

void test("editing selectors creates no default theme CSS", () => {
  const style = parsed.descriptor.styles[0]!;
  assert.equal(style.scoped, true);
  const compiled = compileStyle({
    source: style.content,
    filename: "button.vue",
    id: "button",
    scoped: true,
  });
  assert.deepEqual(compiled.errors, []);
  assert.match(style.content, /&:focus-visible/);
  assert.match(style.content, /&\[data-loading\]/);
  // Empty nested selectors disappear when a production minifier runs.
  assert.doesNotMatch(compiled.code, /(?:color|padding|background)\s*:/);
});
