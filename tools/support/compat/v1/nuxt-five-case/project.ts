import { existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import type { ViteCombination, ViteTopology } from "../vite-five-case/plan.ts";
import {
  link,
  write,
  writeViteProject,
  type ViteProject,
  type ViteToolchain,
} from "../vite-five-case/project.ts";

/** Minifiers and hashes are Nuxt's own; without them the output names its source. */
const config = (workspaceDir: string, vapor: boolean) => `import { appendFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const report = process.env.V1_NUXT_REPORT;
const nuxt = createRequire(createRequire(import.meta.url).resolve("@vizejs/nuxt"));
const token = () => nuxt("@vizejs/native").getNativeBuildToken();
const append = (value) => appendFileSync(report, JSON.stringify({ token: token(), ...value }) + "\\n");
// Read-only: it records what each bundle hands every plugin and changes nothing.
const observe = {
  name: "v1-observe",
  apply: "build",
  buildEnd(error) {
    if (error && report) append({ error: error.message });
  },
  writeBundle(_options, bundle) {
    if (!report) return;
    const chunks = Object.values(bundle).filter((item) => item.type === "chunk");
    append({ bundle: this.environment.name, modules: chunks.flatMap((chunk) => chunk.moduleIds) });
  },
};
export default {
  compatibilityDate: "2026-12-01",
  srcDir: "src/",
  // Some layouts keep the component beside the app.
  workspaceDir: path.resolve(import.meta.dirname, ${JSON.stringify(workspaceDir)}),
  modules: ["@vizejs/nuxt"],
${vapor ? "  vue: { vapor: true },\n  vize: { compiler: { vapor: true } },\n" : ""}  devtools: { enabled: false },
  telemetry: false,
  sourcemap: false,
  experimental: { appManifest: false },
  vite: { plugins: [observe], build: { minify: false, cssMinify: false } },
};
`;

/** A Nuxt app around the page and component of the Vite row with the same source. */
export function writeNuxtProject(
  workspace: string,
  toolchain: ViteToolchain,
  combination: ViteCombination,
  topology: ViteTopology,
  boundary: boolean,
): ViteProject {
  const vite = { ...toolchain, plugin: path.join(toolchain.runtime, PLUGIN) };
  const project = writeViteProject(workspace, vite, combination, topology, boundary);
  for (const file of ["vite.config.mjs", "index.html", "src/main.js", "src/main.ts"])
    rmSync(path.join(project.root, file), { force: true });
  const up = `${path.relative(project.root, project.workspace).replaceAll("\\", "/")}/`;
  write(path.join(project.root, "nuxt.config.mjs"), config(up, combination.vapor));
  // Nuxt's generated code imports its dependencies from the app, as in a flat install.
  const modules = path.join(project.root, "node_modules");
  link(toolchain.plugin, path.join(modules, "@vizejs/nuxt"));
  for (const name of packages(path.join(toolchain.runtime, "node_modules")))
    if (!existsSync(path.join(modules, name)))
      link(path.join(toolchain.runtime, "node_modules", name), path.join(modules, name));
  return project;
}

const PLUGIN = "node_modules/@vizejs/vite-plugin";

const packages = (directory: string) =>
  readdirSync(directory)
    .filter((name) => !name.startsWith("."))
    .flatMap((name) =>
      name.startsWith("@")
        ? readdirSync(path.join(directory, name)).map((inner) => `${name}/${inner}`)
        : [name],
    );
