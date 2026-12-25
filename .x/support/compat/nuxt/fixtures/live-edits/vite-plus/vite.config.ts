import stock from "@vitejs/plugin-vue";
import vize from "@vizejs/vite-plugin";
import { defineConfig } from "vite-plus";
import { hostPlugins } from "./host-plugins.mjs";
import { noteBlock } from "./note-block.mjs";

const whitespace = "condense";

export default defineConfig({
  define: { __RELEASE__: JSON.stringify("release-one") },
  plugins: [
    process.env.VIZE_LIVE_STOCK
      ? stock({ template: { compilerOptions: { whitespace } } })
      : vize({ template: { compilerOptions: { whitespace } } }),
    noteBlock(),
    ...hostPlugins(),
  ],
});
