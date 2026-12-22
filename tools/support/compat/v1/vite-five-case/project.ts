import assert from "node:assert/strict";
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { viteSources, type ViteCombination, type ViteTopology } from "./plan.ts";

export interface ViteToolchain {
  /** Directory whose node_modules holds the host packages. */
  runtime: string;
  /** Installed Vue package for each Vue mode the matrix names. */
  vue: Readonly<Record<string, string>>;
  /** The Vize plugin package under test. */
  plugin: string;
}

export interface ViteLayout {
  /** Vite's root and the probe, from the workspace directory. */
  root: string;
  probe: string;
  /** The page's script, from the root's `src`. */
  entry: string;
  /** How the parent imports the probe, and the URL Vite serves it at. */
  specifier: string;
  url: string;
}

/** Where a topology puts the app and the component it renders. */
export function viteLayout(combination: ViteCombination, topology: ViteTopology): ViteLayout {
  const { typed, extension } = combination;
  const entry = typed ? "main.ts" : "main.js";
  const probe = `Probe.${extension}`;
  const inside = (root: string, file: string, specifier: string) => ({
    root,
    probe: `${root}/${file}`,
    entry,
    specifier,
    url: `/${file}`,
  });
  // Vite serves a file outside its root by its real path.
  const outside = (root: string, file: string, specifier: string) => ({
    root,
    probe: file,
    entry,
    specifier,
    url: `/@fs<workspace>/${file}`,
  });
  switch (topology) {
    case "monorepo":
      return outside("packages/app", `packages/ui/src/${probe}`, `@v1/ui/${probe}`);
    case "project-reference":
      return inside("app", `library/src/${probe}`, `../library/src/${probe}`);
    case "alias-package-export":
      return inside("app", `src/${probe}`, `@/${probe}`);
    case "unicode-space":
      return inside("unicode 雪🌸 app", `src/${probe}`, `./${probe}`);
    case "symlink":
      return outside("app", `shared/${probe}`, `./components/${probe}`);
    default:
      return inside("app", `src/${probe}`, `./${probe}`);
  }
}

export interface ViteProject {
  /** Vite's root, as a user passes it to the CLI. */
  root: string;
  /** Everything the project owns; reports name files from here. */
  workspace: string;
  /** The component under test, by its real path. */
  probe: string;
}

function link(target: string, file: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  symlinkSync(target, file, process.platform === "win32" ? "junction" : "dir");
}

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** The parent page: a Vize-compiled SFC that owns the probe and its prop. */
function page(vapor: boolean, specifier: string, label: string | null) {
  const create = vapor ? "createVaporApp" : "createApp";
  return {
    main: `import { ${create} } from "vue";
import App from "./App.vue";
const app = ${create}(App);
app.mount("#app");
globalThis.__v1Unmount = () => app.unmount();
`,
    app: `<script setup${vapor ? " vapor" : ""}>
import Probe from ${JSON.stringify(specifier)};
</script>
<template><Probe${label === null ? "" : ` label="${label}"`} /></template>
`,
  };
}

/** `jsxMode` picks the renderer of JSX; a JSX module is Vize's only when included. */
function pluginOptions({ vapor, extension }: ViteCombination): string {
  const options = [
    ...(extension === "vue" ? [] : [`include: /\\.(?:vue|${extension})$/`]),
    ...(vapor ? ["vapor: true", 'jsxMode: "vapor"'] : []),
  ];
  return options.length > 0 ? `{ ${options.join(", ")} }` : "";
}

const config = (combination: ViteCombination) => `import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import vize from "@vizejs/vite-plugin";

const report = process.env.V1_VITE_REPORT;
const plugin = createRequire(createRequire(import.meta.url).resolve("@vizejs/vite-plugin"));
const token = () => plugin("@vizejs/native").getNativeBuildToken();
// Read-only: it records what the build hands every plugin and changes nothing.
const observe = {
  name: "v1-observe",
  apply: "build",
  buildEnd(error) {
    if (!error || !report) return;
    writeFileSync(report, JSON.stringify({ token: token(), error: error.message }));
  },
  writeBundle(_options, bundle) {
    if (!report) return;
    const chunks = Object.values(bundle).filter((item) => item.type === "chunk");
    writeFileSync(report, JSON.stringify({
      token: token(),
      files: Object.keys(bundle).toSorted(),
      modules: chunks.flatMap((chunk) => chunk.moduleIds),
    }));
  },
};
export default {
  plugins: [vize(${pluginOptions(combination)}), observe],
  resolve: { alias: { "@": path.join(import.meta.dirname, "src") } },
  build: {
    minify: false,
    rollupOptions: { output: { entryFileNames: "app.js", assetFileNames: "[name][extname]" } },
  },
};
`;

export function writeViteProject(
  workspace: string,
  toolchain: ViteToolchain,
  combination: ViteCombination,
  topology: ViteTopology,
  boundary: boolean,
): ViteProject {
  mkdirSync(workspace, { recursive: true });
  workspace = realpathSync(workspace);
  const { entry, specifier, ...place } = viteLayout(combination, topology);
  const root = path.join(workspace, place.root);
  const { typed, extension, vapor } = combination;
  const layout = (text: string) => (topology === "crlf" ? text.replaceAll("\n", "\r\n") : text);

  const installed = path.join(toolchain.runtime, "node_modules");
  const modules = path.join(root, "node_modules");
  const vuePackage = toolchain.vue[combination.vue];
  assert.ok(vuePackage, `no installed Vue for mode ${combination.vue}`);
  const vue = path.join(installed, vuePackage);
  link(path.join(installed, "vite"), path.join(modules, "vite"));
  link(vue, path.join(modules, "vue"));
  link(toolchain.plugin, path.join(modules, "@vizejs/vite-plugin"));

  const compilerOptions = {
    target: "ESNext",
    module: "ESNext",
    moduleResolution: "Bundler",
    strict: true,
    allowJs: true,
    composite: true,
    jsx: "preserve",
  };
  let tsconfig: unknown = { compilerOptions, include: ["src"] };
  if (topology === "monorepo") {
    write(
      path.join(workspace, "package.json"),
      json({ name: "v1-workspace", private: true, workspaces: ["packages/*"] }),
    );
    const library = path.join(workspace, "packages/ui");
    write(
      path.join(library, "package.json"),
      json({ name: "@v1/ui", private: true, type: "module", exports: { "./*": "./src/*" } }),
    );
    link(vue, path.join(library, "node_modules/vue"));
    link(library, path.join(modules, "@v1/ui"));
  } else if (topology === "project-reference") {
    const library = path.join(root, "library");
    write(path.join(library, "tsconfig.json"), json({ compilerOptions, include: ["src"] }));
    write(
      path.join(root, "tsconfig.app.json"),
      json({ compilerOptions, include: ["src"], references: [{ path: "./library" }] }),
    );
    tsconfig = { files: [], references: [{ path: "./tsconfig.app.json" }, { path: "./library" }] };
  } else if (topology === "symlink") {
    const shared = path.join(workspace, "shared");
    mkdirSync(shared);
    // Vite resolves the module's own imports from its real path.
    link(vue, path.join(workspace, "node_modules/vue"));
    link(shared, path.join(root, "src/components"));
  }
  const probe = path.join(workspace, place.probe);
  const sources = viteSources(combination, topology);
  write(probe, boundary ? sources.boundary : sources.positive);
  if (typed && extension === "vue")
    write(
      path.join(path.dirname(probe), "probe-props.ts"),
      layout("export interface ProbeProps {\n  label?: string;\n}\n"),
    );

  const { main, app } = page(vapor, specifier, boundary ? null : "雪🌸 hit");
  write(path.join(root, "src", entry), layout(main));
  write(path.join(root, "src/App.vue"), layout(app));
  write(
    path.join(root, "index.html"),
    `<div id="app"></div>\n<script type="module" src="/src/${entry}"></script>\n`,
  );
  write(
    path.join(root, "package.json"),
    json({ name: "v1-vite-app", private: true, type: "module" }),
  );
  write(path.join(root, "tsconfig.json"), json(tsconfig));
  write(path.join(root, "vite.config.mjs"), config(combination));
  return { root, workspace, probe: realpathSync(probe) };
}
