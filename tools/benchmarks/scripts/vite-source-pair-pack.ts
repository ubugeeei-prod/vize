import path from "node:path";
import { pathToFileURL } from "node:url";
import { array, callable, object } from "./vite-source-pair-data.ts";

const [toolingRoot, output] = process.argv.slice(2);
const imported: unknown = await import(
  pathToFileURL(path.join(toolingRoot, "node_modules/vite-plus/dist/pack.js")).href
);
const builder = callable(object(imported).build);
const loaded: unknown = await import(
  pathToFileURL(path.join(process.cwd(), "vite.config.ts")).href
);
const pack = object(object(object(loaded).default).pack);
const deps = pack.deps === undefined ? {} : object(pack.deps);
await builder({
  ...pack,
  config: false,
  dts: false,
  outDir: output,
  deps: {
    ...deps,
    neverBundle: [
      ...(deps.neverBundle === undefined ? [] : array(deps.neverBundle)),
      "@vizejs/*",
      "vize",
    ],
  },
  report: false,
});
