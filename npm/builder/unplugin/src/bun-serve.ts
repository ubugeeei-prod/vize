// A bunfig.toml `[serve.static] plugins` module for Bun's full-stack dev
// server (`bun ./index.html`, HTML imports in `Bun.serve`). Bun loads it
// lazily and expects a plugin object, not a factory, as the default export.
import vizeBunPlugin from "./bun.ts";
import { BUN_HOT_RELOAD, type VizeBunServeOptions } from "./bun-hot-reload.ts";

// The dev server hot-replaces modules: compiled SFCs carry Vue HMR records.
const options: VizeBunServeOptions = { [BUN_HOT_RELOAD]: true };

export default vizeBunPlugin(options);
