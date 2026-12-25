import { fileURLToPath } from "node:url";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [vue()],
  resolve: {
    // The external-package fixture must exercise this checkout even when a
    // shared pnpm store links the workspace name to another clean worktree.
    alias: [
      {
        find: /^@vizejs\/fresco\/testing$/u,
        replacement: fileURLToPath(new URL("./src/testing/index.ts", import.meta.url)),
      },
      {
        find: /^@vizejs\/fresco$/u,
        replacement: fileURLToPath(new URL("./src/index.ts", import.meta.url)),
      },
    ],
  },
  test: {
    // SFCs must be compiled to their client render functions because Fresco
    // mounts them through its custom renderer, not Vue's SSR renderer.
    environment: "happy-dom",
    include: ["src/**/*.test.ts", "src/**/*.spec.ts", "examples/**/*.{spec,test}.ts"],
  },
  lint: {
    ignorePatterns: ["dist/**"],
    options: {
      typeAware: true,
    },
  },
  fmt: {
    ignorePatterns: ["dist/**"],
  },
  pack: {
    entry: [
      "src/index.ts",
      "src/ascii-font/index.ts",
      "src/components/index.ts",
      "src/composables/index.ts",
      "src/qr-code/index.ts",
      "src/testing/index.ts",
    ],
    format: "esm",
    // NodeNext emission names SFC types through "@vue/runtime-core", which consumers do not
    // depend on. Bundler resolution names them through the declared "vue" peer.
    dts: { vue: true, compilerOptions: { module: "ESNext", moduleResolution: "Bundler" } },
    // Preserve documentation in declarations without shipping it as runtime prose.
    outputOptions: { comments: { jsdoc: false, legal: true, annotation: true } },
    plugins: [
      vue(),
      {
        name: "fresco-declared-types",
        generateBundle(_options, bundle) {
          for (const chunk of Object.values(bundle))
            if (
              chunk.type === "chunk" &&
              chunk.fileName.endsWith(".d.mts") &&
              /\b(?:import\(|from )["']@vue\//u.test(chunk.code)
            )
              this.error(`${chunk.fileName} names a Vue package that Fresco does not declare`);
        },
      },
    ],
    clean: true,
    deps: {
      neverBundle: ["vue"],
    },
  },
});
