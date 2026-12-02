// Exercise #14266 through real slot props, including lazy handler replacement.
import "./quiet.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadClient, upstreamClient, vue } from "./runtime.ts";

async function observe(code: string) {
  const calls: string[] = [];
  const state = vue.reactive({
    event: "pick",
    count: 0,
    onPick: () => calls.push("pick"),
    onShown: () => calls.push("shown"),
    listeners: { pick: () => calls.push("object") },
    extra: { title: "first", onPick: () => calls.push("spread") },
  });
  const compiled = await loadClient(code);
  const Child = vue.defineVaporComponent({ setup: () => state, render: compiled.render });
  let props: Record<string, unknown> = {};
  const slot = (value: Record<string, unknown>) => {
    props = value;
    return document.createTextNode("slot");
  };
  const App = vue.defineVaporComponent(() =>
    vue.createComponent(Child, null, { item: slot, default: slot }),
  );
  const host = document.body.appendChild(document.createElement("div"));
  const app = vue.createVaporApp(App);
  const warnings: string[] = [];
  app.config.warnHandler = (message: string) => warnings.push(message);
  app.config.errorHandler = (error: Error) => {
    throw error;
  };
  const snapshots: unknown[] = [];
  const describe = (value: unknown): unknown =>
    typeof value === "function" ? "handler" : Array.isArray(value) ? value.map(describe) : value;
  const inspect = async () => {
    await vue.nextTick();
    const entries = Object.keys(props)
      .sort()
      .map((key) => [key, props[key]] as const);
    snapshots.push(entries.map(([key, value]) => [key, describe(value)]));
    for (const [key, value] of entries) {
      if (key.startsWith("on") && typeof value === "function") value(new Event("pick"));
      if (key.startsWith("on") && Array.isArray(value)) {
        for (const handler of value) handler(new Event("pick"));
      }
    }
    await vue.nextTick();
  };
  try {
    app.mount(host);
    await inspect();
    state.event = "shown";
    state.onPick = () => calls.push("updated");
    state.listeners = { pick: () => calls.push("object-updated") };
    state.extra = { title: "second", onPick: () => calls.push("spread-updated") };
    await inspect();
    return { snapshots, calls, count: state.count, warnings, html: host.innerHTML };
  } finally {
    app.unmount();
    host.remove();
  }
}

const { cases } = JSON.parse(readFileSync(0, "utf8")) as {
  cases: { source: string; code: string }[];
};
for (const [index, { source, code }] of cases.entries()) {
  const upstream = upstreamClient(source);
  assert.deepEqual(upstream.errors, [], source);
  const expected = await observe(upstream.code);
  if (source === '<slot :onPick="onPick" @pick="onShown"/>') {
    assert.deepEqual(expected.calls, ["pick", "shown", "updated", "shown"]);
  }
  if (source === '<slot @pick="onShown" :onPick="onPick"/>') {
    assert.deepEqual(expected.calls, ["shown", "pick", "shown", "updated"]);
  }
  if (source === '<slot label="literal" @pick="onPick" v-bind="extra" v-on:pick="onShown"/>') {
    assert.deepEqual(expected.calls, [
      "pick",
      "spread",
      "shown",
      "updated",
      "spread-updated",
      "shown",
    ]);
  }
  assert.deepEqual(await observe(code), expected, source);
  if (index === 0) {
    assert.deepEqual(expected.calls, ["pick", "shown", "updated", "shown"]);
    assert.notDeepEqual(await observe(upstreamClient('<slot name="item"/>').code), expected);
  }
}
process.stdout.write(`${JSON.stringify({ cases: cases.length })}\n`);
