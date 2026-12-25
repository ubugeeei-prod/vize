// User plugins of every order. Their edits chain, so a missing or reordered
// call shows on the page, and each call for the component is recorded.
import fs from "node:fs";
import path from "node:path";

const MAIN_MODULE = /\/PluginOrder\.vue(?:\?vue&vize)?$/;
// @vitejs/plugin-vue serves a production script as a module of its own.
const BLOCK_MODULE = /\/PluginOrder\.vue\b.*\btype=(?:script|style)\b/;

function order(stage, enforce, edits) {
  return {
    name: `host-plugins:${stage}`,
    enforce,
    transform(code, id) {
      const main = MAIN_MODULE.test(id);
      if (!main && !BLOCK_MODULE.test(id)) return;
      if (main) {
        const form = code.includes("<template>") ? "authored" : "compiled";
        const call = [this.environment.name, stage, form];
        fs.appendFileSync("plugin-calls.jsonl", `${JSON.stringify(call)}\n`);
      }
      const edited = edits.reduce((text, [from, to]) => text.replace(from, to), code);
      if (edited !== code) return { code: edited, map: null };
    },
  };
}

/** The installed copy of each stateful runtime package that the bundle contains. */
function packageIdentity() {
  return {
    name: "host-plugins:package-identity",
    apply: "build",
    generateBundle(_options, bundle) {
      const copies = {};
      for (const chunk of Object.values(bundle)) {
        for (const id of chunk.type === "chunk" ? Object.keys(chunk.modules) : []) {
          const found =
            /^\0?(.*\/node_modules\/(vue-router|@vue\/(?:reactivity|runtime-[a-z]+)))\//.exec(id);
          if (!found) continue;
          const directory = path.relative(process.cwd(), fs.realpathSync(found[1]));
          const manifest = path.join(found[1], "package.json");
          const { version } = JSON.parse(fs.readFileSync(manifest, "utf8"));
          (copies[found[2]] ??= {})[directory] = version;
        }
      }
      const file = `packages-${this.environment.name}.json`;
      fs.writeFileSync(file, `${JSON.stringify(copies)}\n`);
    },
  };
}

export function hostPlugins() {
  return [
    order("pre", "pre", [
      ['"authored"', '"authored-pre"'],
      ["TEMPLATE_TOKEN", "template-pre"],
      ["rgb(9, 9, 9)", "rgb(10, 20, 30)"],
    ]),
    order("normal", undefined, [['"authored-pre"', '"authored-pre-normal"']]),
    order("post", "post", [['"authored-pre-normal"', '"authored-pre-normal-post"']]),
    packageIdentity(),
  ];
}
