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

async function observe(source: string, code: string, initial: string) {
  const server = await loadServer(
    compilerSsr.compile(source, { mode: "module", vapor: true, prefixIdentifiers: true }).code,
  );
  const html = await serverRenderer.renderToString(
    serverVue.createSSRApp({
      __vapor: true,
      setup: () => ({ data: initial }),
      ssrRender: server.ssrRender,
    }),
  );
  const client = await loadClient(code);
  const state = vue.reactive({ data: initial });
  if (typeof client.bindState === "function") client.bindState(state);
  const app = vue.createVaporSSRApp(
    vue.defineVaporComponent({ setup: () => state, render: client.render }),
  );
  const warnings: string[] = [];
  app.config.warnHandler = (message: string) => warnings.push(message);
  app.config.errorHandler = (error: Error) => {
    throw error;
  };
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = html;
  const serverNodes = [...host.querySelectorAll("*")];
  const snapshots: string[] = [];
  try {
    app.mount(host);
    await vue.nextTick();
    const adopted = [...host.querySelectorAll("*")];
    assert.equal(adopted.length, serverNodes.length);
    assert(
      adopted.every((node, index) => node === serverNodes[index]),
      "reuse every server element",
    );
    for (const value of [initial, "b", "c", "a", "b"]) {
      state.data = value;
      await vue.nextTick();
      const text: Record<string, string> = { a: "foo", b: "bar", c: "baz" };
      assert.equal(host.textContent, text[value]);
      snapshots.push(host.innerHTML);
    }
    assert.deepEqual(warnings, []);
    return snapshots;
  } finally {
    app.unmount();
    host.remove();
  }
}

const { cases } = JSON.parse(readFileSync(0, "utf8")) as {
  cases: { source: string; code: string }[];
};
for (const { source, code } of cases) {
  const upstream = upstreamClient(source);
  assert.deepEqual(upstream.errors, []);
  for (const initial of ["a", "b", "c"]) {
    assert.deepEqual(
      await observe(source, code, initial),
      await observe(source, upstream.code, initial),
      source,
    );
  }
}
process.stdout.write(`${JSON.stringify({ cases: cases.length })}\n`);
