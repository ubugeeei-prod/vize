import type { VizeSfcLoaderOptions } from "@vizejs/rspack-plugin";
import { pluginVize } from "@vizejs/rspack-plugin/rsbuild";

const loaderOptions = {
  sourceMap: true,
  customElement: false,
  compilerOptions: {
    templateSourceMap: true,
    customElements: ["x-button"],
    customRenderer: true,
    runtimeModuleName: "scene-runtime",
  },
} satisfies VizeSfcLoaderOptions;

pluginVize({ loaderOptions });

// @ts-expect-error The plural option accepts a list of tag patterns.
pluginVize({ loaderOptions: { compilerOptions: { customElements: true } } });
// @ts-expect-error Renderer options belong to the SFC compiler.
pluginVize({ customRenderer: true });
