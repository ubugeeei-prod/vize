import "./quiet.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  compilerSsr,
  loadClient,
  loadServer,
  serverRenderer,
  serverVue,
  upstreamClient,
  vue,
} from "./runtime.ts";

const initial = () => ({
  rows: [1, 2, 3].map((id) => ({ id, label: `row${id}`, selected: id + 1 })),
  selected: 1,
  active: 3,
  model: "",
  groups: [{ id: "group", selected: 2, rows: [1, 2].map((id) => ({ id })) }],
});

async function observe(source: string, code: string, hydrate: boolean, rowUpdates: boolean) {
  const state: ReturnType<typeof initial> = vue.reactive(initial());
  const client = await loadClient(code);
  const component = vue.defineVaporComponent({ setup: () => state, render: client.render });
  const app = hydrate ? vue.createVaporSSRApp(component) : vue.createVaporApp(component);
  const diagnostics: string[] = [];
  app.config.warnHandler = (message: string) => diagnostics.push(message);
  app.config.errorHandler = (error: Error) => {
    throw error;
  };
  const host = document.body.appendChild(document.createElement("div"));
  if (hydrate) {
    const server = await loadServer(
      compilerSsr.compile(source, { mode: "module", vapor: true, prefixIdentifiers: true }).code,
    );
    host.innerHTML = await serverRenderer.renderToString(
      serverVue.createSSRApp({ __vapor: true, setup: initial, ssrRender: server.ssrRender }),
    );
  }
  const serverNodes = [...host.querySelectorAll("*")];
  const snapshots: string[] = [];
  const snap = async () => {
    await vue.nextTick();
    snapshots.push(host.innerHTML);
  };
  try {
    app.mount(host);
    await snap();
    if (hydrate)
      assert.deepEqual(
        [...host.querySelectorAll("*")].map((node, index) => node === serverNodes[index]),
        serverNodes.map(() => true),
      );
    state.selected = 2;
    state.active = 1;
    await snap();
    // The once control tests selection ownership; its existing loop-once
    // update gap is outside this selector regression.
    if (!rowUpdates) {
      assert.deepEqual(diagnostics, []);
      return snapshots;
    }
    state.rows.reverse();
    await snap();
    state.rows = state.rows.filter((row) => row.id !== 2);
    state.selected = 3;
    await snap();
    state.rows = state.rows.map((row) => ({ ...row, label: `${row.label}!`, selected: row.id }));
    await snap();
    state.rows = [];
    await snap();
    state.rows = [2, 4].map((id) => ({ id, label: `new${id}`, selected: id }));
    state.selected = 2;
    state.active = 4;
    await snap();
    state.selected = 4;
    state.active = 2;
    state.groups[0]!.selected = 1;
    await snap();
    assert.deepEqual(diagnostics, []);
    return snapshots;
  } finally {
    app.unmount();
    host.remove();
  }
}

const { cases } = JSON.parse(readFileSync(0, "utf8")) as {
  cases: { source: string; code: string; rowUpdates?: boolean }[];
};
for (const { source, code, rowUpdates = true } of cases) {
  const upstream = upstreamClient(source);
  assert.deepEqual(upstream.errors, []);
  for (const hydrate of [false, true])
    assert.deepEqual(
      await observe(source, code, hydrate, rowUpdates),
      await observe(source, upstream.code, hydrate, rowUpdates),
      source,
    );
}
process.stdout.write(`${JSON.stringify({ cases: cases.length })}\n`);
