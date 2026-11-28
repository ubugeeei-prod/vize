import path from "node:path";
import { pathToFileURL } from "node:url";

const [toolingRoot, output] = process.argv.slice(2);
const { build } = await import(
  pathToFileURL(path.join(toolingRoot, "node_modules/vite-plus/dist/pack.js"))
);
const config = (await import(pathToFileURL(path.join(process.cwd(), "vite.config.ts")))).default;
await build({
  ...config.pack,
  config: false,
  dts: false,
  outDir: output,
  deps: {
    ...config.pack.deps,
    neverBundle: [...(config.pack.deps?.neverBundle ?? []), "@vizejs/*", "vize"],
  },
  report: false,
});
