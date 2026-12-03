/** Complete host callback ordering, receiver and lexical-scope parity. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { SourceMap } from "node:module";
import { transformSync } from "@babel/core";
import babelJsx from "@vue/babel-plugin-jsx";
import type { VNode } from "vue";
import { Vue, window, linkedFunction, installed } from "./runtime.ts";

const [inputPath, outputPath] = process.argv.slice(2);
assert.ok(inputPath && outputPath);
const cases = JSON.parse(fs.readFileSync(inputPath, "utf8")) as {
  id: string;
  source: string;
  mapped: boolean;
  code: string;
  map: string | null;
  diagnostics: unknown[];
}[];
assert.deepEqual(installed, { packageVersion: "3.2.26", vueVersion: "3.6.0-rc.10" });

function observe(parent: Node): unknown[] {
  const result: unknown[] = [];
  for (const node of parent.childNodes) {
    if (node.nodeType === 3) {
      const text = node.textContent;
      if (!text) continue;
      const last = result.at(-1);
      if (typeof last === "string") result[result.length - 1] = last + text;
      else result.push(text);
    } else if (node.nodeType === 1) {
      const element = node as Element;
      result.push({
        tag: element.localName,
        attributes: Object.fromEntries(
          [...element.attributes]
            .map((a) => [a.name, a.value])
            .sort(([a], [b]) => a!.localeCompare(b!)),
        ),
        children: observe(element),
      });
    }
  }
  return result;
}

async function trace(code: string) {
  const events: string[] = [];
  const initial = [
    { id: 1, name: "alpha", hidden: false },
    { id: 2, name: "beta", hidden: false },
  ];
  const state = Vue.shallowReactive<Record<string, unknown>>({
    items: initial,
    receiver: { prefix: "receiver" },
    record: (value: string) => events.push(value),
  });
  const render = linkedFunction(code, "App", state, [], { propPublications: 0 }) as () => VNode;
  const host = window.document.createElement("div");
  window.document.body.append(host);
  const warnings: string[] = [];
  const app = Vue.createApp({ setup: () => () => render() });
  app.config.warnHandler = (message) => warnings.push(message);
  app.config.errorHandler = (error) => warnings.push(String(error));
  const identities = new WeakMap<object, number>();
  let next = 0;
  const snapshot = () => ({
    dom: observe(host as unknown as Node),
    text: host.textContent,
    elements: [...host.querySelectorAll("*")].map((element) => {
      if (!identities.has(element)) identities.set(element, next++);
      return identities.get(element)!;
    }),
    warnings: [...warnings],
    events: [...events],
  });
  let mounted = false;
  try {
    app.mount(host as unknown as Parameters<typeof app.mount>[0]);
    mounted = true;
    await Vue.nextTick();
    const phases = [snapshot()];
    const sparse = Array<(typeof initial)[number]>(3);
    sparse[1] = { id: 4, name: "sparse", hidden: false };
    for (const items of [
      [
        { id: 2, name: "beta2", hidden: false },
        { id: 1, name: "alpha2", hidden: true },
      ],
      [],
      sparse,
      initial,
    ]) {
      state.items = items;
      await Vue.nextTick();
      phases.push(snapshot());
    }
    app.unmount();
    mounted = false;
    await Vue.nextTick();
    const before = [...events];
    state.items = [{ id: 9, name: "disposed", hidden: false }];
    await Vue.nextTick();
    assert.deepEqual(events, before, "unmounted callbacks cannot run again");
    return { phases, completeUnmount: host.childNodes.length === 0 };
  } finally {
    if (mounted) app.unmount();
    host.remove();
  }
}

const capture: { installed: typeof installed; cases: unknown[] } = { installed, cases: [] };
const failures: string[] = [];
process.on("exit", () => fs.writeFileSync(outputPath, JSON.stringify(capture, null, 2) + "\n"));
for (const item of cases) {
  const reference = transformSync(item.source, {
    configFile: false,
    babelrc: false,
    filename: "render-expression-original.jsx",
    plugins: [babelJsx],
  });
  assert.equal(typeof reference?.code, "string");
  const expected = await trace(reference!.code!);
  const row = {
    item,
    reference: reference!.code,
    expected,
    actual: null as unknown,
    error: null as string | null,
  };
  capture.cases.push(row);
  try {
    assert.deepEqual(item.diagnostics, [], `${item.id}: executable native contract`);
    assert.equal(item.map !== null, item.mapped, `${item.id}: requested map`);
    if (item.map) {
      const payload = JSON.parse(item.map) as ConstructorParameters<typeof SourceMap>[0];
      assert.equal(
        payload.sourcesContent?.[0],
        item.source,
        "map retains complete authored module",
      );
      const needle = item.code.includes("state.items.map")
        ? "state.items.map"
        : "state.items.flatMap";
      const generated = item.code.slice(0, item.code.indexOf(needle)).split("\n");
      const authored = item.source.slice(0, item.source.indexOf(needle)).split("\n");
      const entry = new SourceMap(payload).findEntry(
        generated.length - 1,
        generated.at(-1)!.length,
      );
      assert.ok(
        "originalLine" in entry && "originalColumn" in entry,
        "the retained host expression has an authored source-map entry",
      );
      assert.equal(entry.originalLine, authored.length - 1, "host expression source line");
      assert.equal(entry.originalColumn, authored.at(-1)!.length, "host expression source column");
    }
    const actual = await trace(item.code);
    row.actual = actual;
    assert.equal(expected.phases.length, 5);
    assert.equal(actual.completeUnmount, true);
    assert.deepEqual(
      actual,
      expected,
      `${item.id}: complete DOM/identity/warnings/callback/disposal trace`,
    );
  } catch (error) {
    row.error = String(error);
    failures.push(`${item.id} (${item.mapped ? "mapped" : "unmapped"}): ${String(error)}`);
  }
}
await window.happyDOM.close();
assert.deepEqual(
  failures,
  [],
  "all original host-expression cases must match the pinned reference",
);
console.log(JSON.stringify({ cases: capture.cases.length, phasesPerRoute: 5 }));
