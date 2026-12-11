import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const [runtimePath, version, domPath] = process.argv.slice(2);
const runtimeUrl = pathToFileURL(runtimePath).href;
const { Window } = await import(pathToFileURL(domPath).href);
const window = new Window();
for (const key of [
  "window",
  "document",
  "Document",
  "Node",
  "Text",
  "Comment",
  "Element",
  "HTMLElement",
  "SVGElement",
  "Event",
  "ShadowRoot",
]) {
  globalThis[key] = key === "window" ? window : window[key];
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "vue" || specifier === "vue/vapor") {
      return { url: runtimeUrl, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const modules = JSON.parse(Buffer.concat(chunks).toString("utf8"));
const vue = await import(runtimeUrl);
assert.equal(vue.version, version);

const originalWarn = console.warn;
try {
  for (const [mode, code] of Object.entries(modules)) {
    const url = `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
    const { default: component } = await import(url);
    assert.equal(component.__vapor, true);
    const warnings = [];
    const host = window.document.createElement("div");
    window.document.body.append(host);
    const app = vue.createVaporApp(component);
    app.config.warnHandler = (message) => warnings.push(message);
    console.warn = (message) => warnings.push(String(message));
    try {
      app.mount(host);
      assert.equal(host.innerHTML, "<button>go</button>");
      assert.deepEqual(warnings, []);
      host.querySelector("button").click();
      await vue.nextTick();
      const expected =
        mode === "dev" && version === "3.6.0-rc.17"
          ? ['Property "$id" was accessed during render but is not defined on instance.']
          : [];
      assert.deepEqual(
        warnings.map((message) => message.replace(/^\[Vue warn\]:\s*/, "")),
        expected,
      );
    } finally {
      app.unmount();
      host.remove();
    }
    assert.equal(host.innerHTML, "");
  }
} finally {
  console.warn = originalWarn;
  await window.happyDOM.close();
}
