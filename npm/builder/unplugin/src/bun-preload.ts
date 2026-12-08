// A bunfig.toml `preload` module: `preload = ["@vizejs/unplugin/bun/preload"]`
// (for `bun run`) or `[test] preload = [...]` (for `bun test`) registers the
// Vize runtime plugin with default options before any module is imported.
import type { BunPlugin } from "unplugin";
import vizeBunPlugin from "./bun.ts";

const bun = (globalThis as { Bun?: { plugin(plugin: BunPlugin): unknown } }).Bun;
if (!bun) {
  throw new Error("[vize] @vizejs/unplugin/bun/preload is a Bun preload module; run it with Bun.");
}
bun.plugin(vizeBunPlugin());
