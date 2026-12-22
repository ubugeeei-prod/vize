import path from "node:path";
import { realpathSync } from "node:fs";
import { HOST_PLUGINS } from "../vite-five-case/hosts.ts";
import type { ViteCombination, ViteTopology } from "../vite-five-case/plan.ts";
import {
  link,
  viteLayout,
  write,
  writeViteProject,
  type ViteProject,
  type ViteToolchain,
} from "../vite-five-case/project.ts";
import { museaSources } from "./plan.ts";

const config = (
  { host, vue }: ViteCombination,
  include: string[],
) => `import { appendFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import vize from "@vizejs/vite-plugin";
import { musea } from "@vizejs/vite-plugin-musea";
${host ? `import host from "${HOST_PLUGINS[host].from}";\n` : ""}
const report = process.env.V1_MUSEA_REPORT;
const installed = "node_modules/@vizejs/vite-plugin-musea/package.json";
const plugin = createRequire(realpathSync(path.join(import.meta.dirname, installed)));
const token = () => plugin("@vizejs/native").getNativeBuildToken();
const append = (value) => appendFileSync(report, JSON.stringify({ token: token(), ...value }) + "\\n");
// Read-only: it records what the build hands every plugin and changes nothing.
const observe = {
  name: "v1-observe",
  apply: "build",
  buildEnd(error) {
    if (error && report) append({ error: error.message });
  },
  writeBundle(_options, bundle) {
    if (!report) return;
    const chunks = Object.values(bundle).filter((item) => item.type === "chunk");
    append({ modules: chunks.flatMap((chunk) => chunk.moduleIds) });
  },
};
export default {
  plugins: [
    vize(${host ? `{ vueVersion: ${JSON.stringify(vue)} }` : ""}),
    ${host ? "host(),\n    " : ""}musea({
      include: ${JSON.stringify(include)},${host ? `\n      vueVersion: ${JSON.stringify(vue)},` : ""}
    }),
    observe,
  ],
  resolve: { alias: { "@": path.join(import.meta.dirname, "src") } },
  build: { minify: false },
};
`;

/** The app of a Vite row with an art file beside its page; the art is under test. */
export function writeMuseaProject(
  workspace: string,
  toolchain: ViteToolchain,
  combination: ViteCombination,
  topology: ViteTopology,
  boundary: boolean,
): ViteProject {
  const vite = {
    ...toolchain,
    plugin: path.join(toolchain.runtime, "node_modules/@vizejs/vite-plugin"),
  };
  const project = writeViteProject(workspace, vite, combination, topology, boundary);
  link(toolchain.plugin, path.join(project.root, "node_modules/@vizejs/vite-plugin-musea"));
  // Musea reads components below the app and the directories that `include` names.
  const { root, probe } = viteLayout(combination, topology);
  const include = ["src/**/*.art.vue"];
  if (!probe.startsWith(`${root}/`))
    include.push(`${path.posix.relative(root, path.posix.dirname(probe))}/**/*.art.vue`);
  write(path.join(project.root, "vite.config.mjs"), config(combination, include));
  const file = path.join(project.root, "src/Probe.art.vue");
  const sources = museaSources(combination, topology);
  write(file, boundary ? sources.boundary : sources.positive);
  return { ...project, probe: realpathSync(file) };
}
