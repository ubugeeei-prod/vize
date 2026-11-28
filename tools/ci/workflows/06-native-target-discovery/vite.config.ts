import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";

const directory = fileURLToPath(new URL("./", import.meta.url));
const artifactRoot = process.env.VIZE_NATIVE_TARGET_ARTIFACTS;
if (!artifactRoot)
  throw new Error("The native target observer requires its owned artifact directory.");

export default defineConfig({
  pack: {
    entry: [
      path.join(directory, "scripts/runtime-hook.ts"),
      path.join(directory, "scripts/binding-token.ts"),
      path.join(directory, "scripts/verify-observer.ts"),
    ],
    outDir: path.join(artifactRoot, "observer"),
    format: "esm",
    deps: { neverBundle: ["@vizejs/native"] },
    target: "node22.0.0",
    dts: false,
    clean: true,
  },
});
