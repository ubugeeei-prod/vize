import type { VizeSfcLoaderOptions } from "@vizejs/rspack-plugin";
import { pluginVize } from "@vizejs/rspack-plugin/rsbuild";

const loaderOptions = {
  sourceMap: true,
  customElement: false,
  compilerOptions: {
    templateSourceMap: true,
    customElements: ["x-button"],
    customRenderer: true,
    vaporIndexedIf: false,
    runtimeModuleName: "scene-runtime",
    whitespace: "preserve",
    propsDestructure: "error",
    templateComments: true,
    templateHoistStatic: false,
    templateCacheHandlers: true,
  },
} satisfies VizeSfcLoaderOptions;

pluginVize({ loaderOptions });

// @ts-expect-error The plural option accepts a list of tag patterns.
pluginVize({ loaderOptions: { compilerOptions: { customElements: true } } });
// @ts-expect-error Renderer options belong to the SFC compiler.
pluginVize({ customRenderer: true });

// @ts-expect-error The native compiler only accepts the four whitespace strategies.
pluginVize({ loaderOptions: { compilerOptions: { whitespace: "trim" } } });
// @ts-expect-error Only the "error" policy is accepted alongside booleans.
pluginVize({ loaderOptions: { compilerOptions: { propsDestructure: "warn" } } });
