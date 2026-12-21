/** Observe native and Babel output on the same mounted Vue runtime. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { transformSync } from "@babel/core";
import babelJsx from "@vue/babel-plugin-jsx";
import { linkedFunction, Vue, window } from "./runtime.ts";

type Packet = { id: string; source: string; code: string };
const packets: Packet[] = JSON.parse(readFileSync(0, "utf8"));
assert.deepEqual(
  packets.map(({ id }) => id),
  ["prefix", "third", "default", "rest"],
);

async function observe(code: string, id: string) {
  const reads: string[] = [];
  const warnings: string[] = [];
  const state = Vue.reactive({
    items: id === "default" ? [undefined, "b"] : ["a", "b"],
    read(value: string) {
      reads.push(value);
      return value;
    },
  });
  const render = linkedFunction(code, "App", state, [], {
    propPublications: 0,
  }) as () => ReturnType<typeof Vue.h>;
  const app = Vue.createApp({ render });
  app.config.warnHandler = (warning) => warnings.push(warning);
  const host = window.document.createElement("div");
  const phases: { html: string; reads: string[]; warnings: string[] }[] = [];
  const capture = () =>
    phases.push({ html: host.innerHTML, reads: reads.splice(0), warnings: warnings.splice(0) });
  try {
    app.mount(host as unknown as Parameters<typeof app.mount>[0]);
    capture();
    state.items = ["c", "d", "e"];
    await Vue.nextTick();
    capture();
    state.items = [];
    await Vue.nextTick();
    capture();
  } finally {
    app.unmount();
    capture();
  }
  assert.equal(phases.length, 4);
  return phases;
}

const initial: Record<string, [string, string[]]> = {
  prefix: ["<ul><li>A</li><li>B</li></ul>", ["A", "B"]],
  third: ["<ul><li>a0:2</li><li>b1:2</li></ul>", ["a", "b"]],
  default: ["<ul><li>fallback</li><li>b</li></ul>", ["fallback"]],
  rest: ["<ul><li>a3</li><li>b3</li></ul>", ["a", "b"]],
};
let phases = 0;
for (const { id, source, code } of packets) {
  const babel = transformSync(source, {
    babelrc: false,
    configFile: false,
    plugins: [[babelJsx, { optimize: false }]],
  });
  assert.ok(babel?.code);
  const expected = await observe(babel.code, id);
  const [html, reads] = initial[id]!;
  assert.deepEqual(expected[0], { html, reads, warnings: [] });
  const actual = await observe(code, id);
  assert.deepEqual(actual, expected, id);
  phases += actual.length;
}
process.stdout.write(JSON.stringify({ cases: packets.length, phases }));
