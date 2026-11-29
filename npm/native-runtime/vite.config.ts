import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";
import { nativeCompiler, nativeSfcPlugin } from "./src/compiler.js";
import type { CompiledNativeSource } from "./src/compiler-source.js";

const root = fileURLToPath(new URL("./", import.meta.url));
const sources = new Map<string, CompiledNativeSource>();

export default defineConfig({
  lint: { ignorePatterns: ["dist/**"], options: { typeAware: true } },
  fmt: { ignorePatterns: ["dist/**"] },
  pack: {
    entry: ["src/index.ts", "src/native-renderer.ts", "src/build.ts", "src/development.ts"],
    format: "esm",
    target: "node22.0.0",
    dts: { vue: true, resolver: "tsc" },
    deps: {
      dts: { neverBundle: true },
      neverBundle: [
        "vue",
        "vite-plus",
        "@vizejs/native",
        "@vizejs/vite-plugin",
        "@vizejs/marquette",
        "@vizejs/marquette/adapter",
      ],
    },
    clean: true,
    plugins: [
      nativeSfcPlugin(root, nativeCompiler, sources),
      {
        name: "vize-native-runtime:producer-receipt",
        generateBundle() {
          if (sources.size !== 3)
            throw new Error("Expected all three canonical runtime primitives.");
          this.emitFile({
            type: "asset",
            fileName: "sfc-build.json",
            source:
              JSON.stringify(
                {
                  format: "vize.native-runtime.primitives",
                  formatVersion: 1,
                  compilerBuildToken: nativeCompiler().getNativeBuildToken(),
                  sources: [...sources.values()].sort((left, right) =>
                    left.file.localeCompare(right.file),
                  ),
                },
                null,
                2,
              ) + "\n",
          });
        },
      },
    ],
  },
});
