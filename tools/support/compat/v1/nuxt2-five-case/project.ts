import { existsSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import {
  applyViteEdit,
  replaceOnce,
  type ViteCombination,
  type ViteTopology,
} from "../vite-five-case/plan.ts";
import {
  link,
  write,
  writeViteProject,
  type ViteProject,
  type ViteToolchain,
} from "../vite-five-case/project.ts";
import { NUXT2_RULE, nuxt2Sources } from "./plan.ts";

/** One finished compilation of the `client` or the `server` bundle. */
export interface Nuxt2Compiled {
  name: string;
  errors: string[];
  modules: string[];
}

/** Vize writes its lint config here: above every file that the project lints. */
export const lintConfig = ({ root, workspace, probe }: ViteProject) =>
  path.relative(root, path.join(isInside(root, probe) ? root : workspace, ".oxlint.vize.json"));

export const isInside = (directory: string, file: string) =>
  file.startsWith(`${directory}${path.sep}`);

/** A component beside the app has no `tsconfig.json` above it, so the app names its own. */
const TYPESCRIPT = `["@nuxt/typescript-build", {
    typeCheck: false,
    loaders: { ts: { configFile: path.join(__dirname, "tsconfig.json") } },
  }]`;

const config = (
  typed: boolean,
  configFile: string,
  include: string[],
) => `import { appendFileSync } from "fs";
import path from "path";

// Read-only: it records what each finished compilation holds and changes nothing.
const compiled = ({ name, stats: { compilation } }) => {
  if (!process.env.V1_NUXT_REPORT) return;
  const errors = compilation.errors.map((error) => error.message);
  const modules = compilation.modules.flatMap((module) => module.modules ?? [module]);
  const files = [...new Set(modules.map((module) => module.resource).filter(Boolean))];
  const line = JSON.stringify({ name, errors, modules: files });
  appendFileSync(process.env.V1_NUXT_REPORT, line + "\\n");
};
// A CI host gets no banner, so the address cannot come from the terminal.
const listen = (server) => {
  if (!process.env.V1_NUXT_REPORT) return;
  appendFileSync(process.env.V1_NUXT_REPORT + ".port", String(server.address().port));
};
export default {
  srcDir: "src/",
  modules: ["@vizejs/nuxt"],
  buildModules: [${typed ? TYPESCRIPT : ""}],
  telemetry: false,
  vize: { lint: { configFile: ${JSON.stringify(configFile)} }, checker: { include: ${JSON.stringify(include)} } },
  hooks: { "build:compiled": compiled, listen },
  // Minifiers and hashes are Nuxt's own; without them the output names its source.
  build: { terser: false, html: { minify: false }, friendlyErrors: false },
};
`;

const portablePath = (file: string) => file.replaceAll("\\", "/");

const packages = (directory: string) =>
  readdirSync(directory)
    .filter((name) => !name.startsWith("."))
    .flatMap((name) =>
      name.startsWith("@")
        ? readdirSync(path.join(directory, name)).map((inner) => `${name}/${inner}`)
        : [name],
    );

/** A Nuxt 2 app around the page and component of the Vite row with the same source. */
export function writeNuxt2Project(
  workspace: string,
  toolchain: ViteToolchain,
  combination: ViteCombination,
  topology: ViteTopology,
  boundary: boolean,
): ViteProject {
  const project = writeViteProject(workspace, toolchain, combination, topology, boundary);
  const { root } = project;
  const modules = path.join(root, "node_modules");
  for (const file of ["vite.config.mjs", "index.html", "src/main.js", "src/main.ts"])
    rmSync(path.join(root, file), { force: true });
  // These are the host packages of a Vite project.
  for (const name of ["vite", "@vitejs", "@vizejs"])
    rmSync(path.join(modules, name), { recursive: true, force: true });
  const installed = path.join(toolchain.runtime, "node_modules");
  for (const name of packages(installed))
    if (!existsSync(path.join(modules, name)))
      link(path.join(installed, name), path.join(modules, name));

  // A component beside the app's sources is named by its whole path.
  const beside = isInside(path.join(root, "src"), project.probe) ? [] : [project.probe];
  const include = ["src/**/*.vue", ...beside].map(portablePath);
  write(
    path.join(root, "nuxt.config.js"),
    config(combination.typed, portablePath(lintConfig(project)), include),
  );
  // Vize reads the lint rules of a project from its Vite config.
  const rules = `{ ${JSON.stringify(NUXT2_RULE)}: "error" }`;
  write(
    path.join(root, "vite.config.mjs"),
    `export default { vue: { linter: { rules: ${rules} } } };\n`,
  );
  write(
    path.join(root, "src/pages/index.vue"),
    '<script setup>\nimport App from "../App.vue";\n</script>\n<template><App /></template>\n',
  );
  if (topology === "monorepo") {
    // webpack 4 reads no package exports, so the app names the file.
    write(
      path.join(project.workspace, "packages/ui/package.json"),
      `${JSON.stringify({ name: "@v1/ui", private: true }, null, 2)}\n`,
    );
    const parent = path.join(root, "src/App.vue");
    const text = readFileSync(parent, "utf8");
    write(parent, applyViteEdit(text, replaceOnce(text, "@v1/ui/", "@v1/ui/src/")));
  }
  // Nuxt 2 reads the config beside it, which must name the app's own files.
  if (topology === "project-reference")
    renameSync(path.join(root, "tsconfig.app.json"), path.join(root, "tsconfig.json"));
  if (combination.typed)
    write(
      path.join(root, "src/vue-shim.d.ts"),
      'declare module "*.vue" {\n  import Vue from "vue";\n  export default Vue;\n}\n',
    );
  const { positive, boundary: edge } = nuxt2Sources(combination, topology);
  write(project.probe, boundary ? edge : positive);
  return project;
}
