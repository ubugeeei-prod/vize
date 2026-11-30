import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

import { expandConfigDir } from "./typecheck-baseline-config-dir.ts";
import { loadTsconfigExtendsChain } from "./typecheck-baseline-extends-chain.ts";
import {
  mergePathRewrites,
  rewriteOutsideAliasPaths,
} from "./typecheck-baseline-outside-aliases.ts";
import {
  isolatedOverlayBaseUrl,
  resolvePackageExtends,
  rewriteOutsidePackagePaths,
  rewriteOutsideRootDirs,
  rewriteOutsideTypeRoots,
} from "./typecheck-baseline-outside-paths.ts";
import { rewriteOutsideVueCompilerOptions } from "./typecheck-baseline-outside-vue-compiler.ts";
import { rewriteOutsideCompilerPlugins } from "./typecheck-baseline-outside-compiler-plugins.ts";
import {
  mergeLocalVueRuntimePaths,
  rewriteLocalVueRuntimePaths,
} from "./typecheck-baseline-outside-vue-runtime-paths.ts";
import { typecheckCorpusGlobs, type CorpusProject } from "./tool-matrix-command.ts";
import { typecheckWorkingDirectory } from "./typecheck-working-directory.ts";

/** A fixture project with the source tsconfig its baseline extends. */
export interface BaselineProject extends CorpusProject {
  readonly id: string;
  readonly tsconfig: string;
  readonly typecheckPerformance?: {
    readonly workingDirectory?: unknown;
    readonly corpusGlobs?: readonly string[];
    readonly baseline?: { readonly tsconfig?: string };
  };
}

/** The Vize `check --format json` report fields the baseline reads. */
export interface VizeTypecheckReport {
  readonly files: readonly { readonly file: string }[];
  readonly fileCount: number;
}

/**
 * Materialize the exact Vue corpus Vize checked as a vue-tsc project.
 *
 * The fixture's pinned tsconfig remains the source of compiler options, while
 * `files` replaces solution-style or incomplete include lists. This makes the
 * baseline compare the same authored SFCs instead of silently checking none.
 *
 * `files` alone is not enough, though, and #3738 is what that costs. A `files`
 * list seeds the program with those roots and nothing else, so every ambient
 * declaration the fixture owns — `declare global`, `declare namespace`, module
 * augmentation — falls out of the program unless some SFC happens to import it,
 * which ambient files by definition are not imported. The baseline then reports
 * the project's own globals as undeclared and the ledger scores that against
 * Vize: on run 30738583070 all 24 of lx-music-desktop's "false negatives" were
 * `Cannot find namespace 'LX'` or `Property 'lx' does not exist on 'Window'`,
 * both declared in its `src/**\/*.d.ts`, and restoring the glob below takes the
 * baseline from 25 diagnostics over the Vue corpus to 1 — the one Vize agrees
 * with. `elk`, `voicevox`, `vuestic-admin` and `misskey` fail the same way.
 *
 * Declaration files are the right thing to add back and the only thing:
 * they are the fixture's type *environment*, never the comparison's subject, so
 * they cannot change which SFCs are checked, and every diagnostic reported
 * inside one is already excluded from scoring for being non-Vue. Their roots
 * follow the owning tsconfig directory and the measured corpus roots. A root
 * tsconfig still gets the whole fixture, but a package-local tsconfig does not
 * pull sibling app declarations that can import their own `.vue` files into the
 * baseline program (#4461). `exclude` is ours rather than the fixture's for the
 * same reason — the glob is ours, and it must not reach into installed or built
 * output. It cannot narrow the compared corpus, because `exclude` never applies
 * to `files`.
 *
 * The generated baseline lives beside the source config rather than at fixture
 * root. Several workspace fixtures, including vue-vben-admin, resolve
 * `compilerOptions.types` through package-local `node_modules` entries such as
 * `playground/node_modules/@vben/types`; moving the config to a root-level
 * `.vize-baseline` directory makes TypeScript skip those package-local links and
 * turns a usable baseline into a configuration failure.
 *
 * The baseline also has to list non-Vue authored scripts that the compared SFCs
 * import. Composite projects reject imported files that are not in the project
 * file list (`TS6307`), and that is an instrument failure rather than a Vize
 * diagnostic. These support globs deliberately exclude `.vue`, so `files` still
 * fixes the comparable SFC corpus while TypeScript can build the same project
 * graph around it.
 *
 * Dot-directories need literal include roots, because a TypeScript wildcard
 * segment never descends into one: `<fixture>/**\/*.d.ts` misses
 * `.nuxt/imports.d.ts` and `docs/.vitepress/utils.ts`, while literal
 * `<fixture>/.nuxt/**` or `<fixture>/docs/.vitepress/**` matches them. The
 * source config's own directory and every checked-file dot ancestor are therefore
 * globbed by name. Installed package manager internals stay excluded even when
 * Vize reports a dependency path under `node_modules/.pnpm`.
 */
export function materializeBaselineProject(
  fixtureRoot: string,
  reportDir: string,
  project: BaselineProject,
  vizeReport: VizeTypecheckReport,
): { path: string; source: string; sourceProject: string } {
  const sourceProject = project.typecheckPerformance?.baseline?.tsconfig ?? project.tsconfig;
  const sourcePath = resolve(fixtureRoot, sourceProject);
  const artifactPath = join(reportDir, `${project.id}-vue-tsc.tsconfig.json`);
  const outputPath = join(
    dirname(sourcePath),
    ".vize-baseline",
    `${project.id}-vue-tsc.tsconfig.json`,
  );
  const configDir = dirname(outputPath);
  const globRoots = vueGlobSourceRoots(fixtureRoot, project);
  const sourceBaseRoots =
    globRoots.length > 0 ? globRoots : vizeReportSourceRoots(fixtureRoot, vizeReport);
  const declarationIncludes = tsconfigDeclarationIncludes(fixtureRoot, sourcePath, configDir);
  // `readdirSync` order is filesystem-dependent and `Set` keeps insertion order,
  // so the discovered roots are sorted to keep the generated config byte-stable
  // for the same fixture.
  const dotRoots = [
    ...new Set([
      ...dotDirectoryIncludeRoots(fixtureRoot, vizeReport),
      ...discoverDotDirectoryIncludeRoots(sourceBaseRoots),
    ]),
  ].sort((a, b) => a.localeCompare(b));
  const ambientRoots = [
    ...new Set(
      [dirname(sourcePath), ...sourceBaseRoots, ...dotRoots].map((root) =>
        configRelativePath(configDir, root),
      ),
    ),
  ];
  const sourceRoots = [
    ...new Set(
      [...sourceBaseRoots, ...dotRoots].map((root) => configRelativePath(configDir, root)),
    ),
  ];
  const config: Record<string, unknown> = {
    extends: configRelativePath(configDir, sourcePath),
    compilerOptions: {
      // The release matrix runs the current pinned vue-tsc/TypeScript baseline
      // against old fixture configs. Inherited TS 6 deprecation errors are not
      // project diagnostics, and without this the baseline aborts before it can
      // measure the same SFC corpus as Vize.
      ignoreDeprecations: "6.0",
      // The generated config is the measurement harness, not a source root. If
      // TypeScript infers `rootDir` from `.vize-baseline`, every file outside
      // that directory becomes TS6059 noise and the baseline stops measuring
      // Vize. Pin it to the fixture corpus root instead.
      rootDir: configRelativePath(configDir, fixtureRoot),
      ...outsideCompilerOptions(
        fixtureRoot,
        sourcePath,
        configDir,
        typecheckWorkingDirectory(project, fixtureRoot),
      ),
    },
    files: vizeReport.files
      .slice(0, vizeReport.fileCount)
      .map((entry) => configRelativePath(configDir, resolve(fixtureRoot, entry.file))),
    include: [
      ...ambientRoots.map((root) => `${root}/**/*.d.ts`),
      ...declarationIncludes,
      ...sourceRoots.flatMap((root) => sourceIncludeGlobs(root)),
      ...dotRoots.map((root) => `${configRelativePath(configDir, root)}/**/*.vue`),
    ],
    exclude: ambientRoots.flatMap((root) => [`${root}/**/node_modules/**`, `${root}/**/dist/**`]),
    references: [],
  };
  const vueCompilerOptions = rewriteOutsideVueCompilerOptions(fixtureRoot, sourcePath, configDir);
  if (vueCompilerOptions != null) config.vueCompilerOptions = vueCompilerOptions;
  const source = `${JSON.stringify(config, null, 2)}\n`;
  mkdirSync(configDir, { recursive: true });
  writeFileSync(outputPath, source);
  writeFileSync(artifactPath, source);
  return { path: outputPath, source, sourceProject };
}

function outsideCompilerOptions(
  fixtureRoot: string,
  sourcePath: string,
  configDir: string,
  packageRoot: string,
): Record<string, unknown> {
  const options: Record<string, unknown> = {};
  const runtimePaths = rewriteLocalVueRuntimePaths(packageRoot, configDir);
  if (packageRoot !== fixtureRoot && runtimePaths != null) {
    for (const [name, paths] of Object.entries(runtimePaths)) {
      runtimePaths[`${name}/*`] = paths.map((path) => `${path}/*`);
    }
  }
  const paths = mergeLocalVueRuntimePaths(
    mergePathRewrites(
      rewriteOutsidePackagePaths(fixtureRoot, sourcePath, configDir),
      rewriteOutsideAliasPaths(fixtureRoot, sourcePath, configDir),
    ),
    runtimePaths,
  );
  if (paths != null) options.paths = paths;
  if (paths != null && isolatedOverlayBaseUrl(sourcePath, fixtureRoot) != null) {
    options.baseUrl = ".";
  }
  const typeRoots = rewriteOutsideTypeRoots(fixtureRoot, sourcePath, configDir);
  if (typeRoots != null) options.typeRoots = typeRoots;
  const rootDirs = rewriteOutsideRootDirs(fixtureRoot, sourcePath, configDir);
  if (rootDirs != null) options.rootDirs = rootDirs;
  const plugins = rewriteOutsideCompilerPlugins(fixtureRoot, sourcePath, configDir);
  if (plugins != null) options.plugins = plugins;
  const types = rewriteRelativeCompilerTypes(fixtureRoot, sourcePath, configDir);
  if (types != null) options.types = types;
  return options;
}

function rewriteRelativeCompilerTypes(
  fixtureRoot: string,
  sourcePath: string,
  configDir: string,
): unknown[] | null {
  let declared: { values: readonly unknown[]; dir: string } | null = null;
  for (const entry of [
    ...loadTsconfigExtendsChain(sourcePath, (fromConfig, specifier) =>
      resolveTsconfigExtends(fromConfig, specifier, fixtureRoot),
    ),
  ].reverse()) {
    const types = entry.config.compilerOptions?.types;
    if (Array.isArray(types)) declared = { values: types, dir: entry.dir };
  }
  if (declared == null) return null;
  let changed = false;
  const values = declared.values.map((entry) => {
    if (typeof entry !== "string" || !entry.startsWith(".")) return entry;
    changed = true;
    return configRelativePath(configDir, resolve(declared.dir, entry));
  });
  return changed ? values : null;
}

function configRelativePath(from: string, to: string): string {
  const path = relative(from, to).replaceAll("\\", "/");
  if (isAbsolute(path) || /^[A-Za-z]:\//u.test(path)) return path;
  return path.startsWith(".") ? path : `./${path}`;
}

function vueGlobSourceRoots(fixtureRoot: string, project: CorpusProject): string[] {
  const globs = typecheckCorpusGlobs(project);
  if (!Array.isArray(globs)) return [];
  return globs.map((glob) => resolve(fixtureRoot, literalGlobRoot(glob)));
}

function vizeReportSourceRoots(fixtureRoot: string, vizeReport: VizeTypecheckReport): string[] {
  const roots: string[] = [];
  const files = Array.isArray(vizeReport.files)
    ? vizeReport.files.slice(0, vizeReport.fileCount)
    : [];
  for (const entry of files) {
    if (typeof entry?.file !== "string") continue;
    const root = literalGlobRoot(entry.file);
    roots.push(resolve(fixtureRoot, root));
  }
  return [...new Set(roots)].sort((a, b) => a.localeCompare(b));
}

function tsconfigDeclarationIncludes(
  fixtureRoot: string,
  sourcePath: string,
  configDir: string,
): string[] {
  const declarationIncludes = winningTsconfigInclude(sourcePath, fixtureRoot);
  if (declarationIncludes == null) return [];
  const roots: string[] = [];
  for (const glob of declarationIncludes.value) {
    if (!declarationGlobCanMatch(glob)) continue;
    const normalized = glob.replaceAll("\\", "/");
    const root = literalGlobRoot(normalized);
    const suffix = normalized.slice(root.length).replace(/^\//u, "");
    const resolved = resolve(
      declarationIncludes.dir,
      expandConfigDir(root, declarationIncludes.dir),
    );
    if (!isInsideOrEqual(fixtureRoot, resolved)) continue;
    const relativeRoot = configRelativePath(configDir, resolved);
    roots.push(suffix.length === 0 ? relativeRoot : `${relativeRoot}/${suffix}`);
  }
  return [...new Set(roots)].sort((a, b) => a.localeCompare(b));
}

function winningTsconfigInclude(
  sourcePath: string,
  fixtureRoot: string,
): { value: string[]; dir: string } | null {
  let value: string[] | undefined;
  let dir: string | undefined;
  for (const entry of [
    ...loadTsconfigExtendsChain(sourcePath, (fromConfig, specifier) =>
      resolveTsconfigExtends(fromConfig, specifier, fixtureRoot),
    ),
  ].reverse()) {
    if (!Array.isArray(entry.config?.include)) continue;
    value = (entry.config.include as readonly unknown[]).filter(
      (include): include is string => typeof include === "string",
    );
    dir = entry.dir;
  }
  return value == null ? null : { value, dir: dir! };
}

function resolveTsconfigExtends(
  fromConfig: string,
  specifier: string,
  fixtureRoot: string,
): string | null {
  if (typeof specifier !== "string") return null;
  if (specifier.startsWith("./") || specifier.startsWith("../")) {
    const resolved = resolve(dirname(fromConfig), specifier);
    if (existsSync(resolved)) return resolved;
    if (!resolved.endsWith(".json") && existsSync(`${resolved}.json`)) return `${resolved}.json`;
    return null;
  }
  return resolvePackageExtends(fromConfig, specifier, fixtureRoot);
}

function declarationGlobCanMatch(glob: unknown): boolean {
  return (
    typeof glob === "string" &&
    (glob.includes(".d.ts") || glob.includes(".d.mts") || glob.includes(".d.cts"))
  );
}

function literalGlobRoot(glob: unknown): string {
  if (typeof glob !== "string" || glob.length === 0) return ".";
  const firstMagic = glob.search(/[*?[\]{}]/u);
  const prefix = firstMagic < 0 ? glob : glob.slice(0, firstMagic);
  const slash = prefix.lastIndexOf("/");
  const root = slash < 0 ? "" : prefix.slice(0, slash);
  return root.length === 0 ? "." : root;
}

function dotDirectoryIncludeRoots(fixtureRoot: string, vizeReport: VizeTypecheckReport): string[] {
  const roots: string[] = [];
  const files = Array.isArray(vizeReport.files)
    ? vizeReport.files.slice(0, vizeReport.fileCount)
    : [];
  for (const entry of files) {
    if (typeof entry?.file !== "string") continue;
    const segments = entry.file.replaceAll("\\", "/").split("/");
    for (let index = 0; index < segments.length - 1; index += 1) {
      const segment = segments[index];
      if (!isDotDirectory(segment)) continue;
      if (hasAncestorSegment(segments, index, "node_modules")) continue;
      roots.push(resolve(fixtureRoot, ...segments.slice(0, index + 1)));
    }
  }
  return roots;
}

function hasAncestorSegment(segments: readonly string[], end: number, expected: string): boolean {
  for (let index = 0; index < end; index += 1) {
    if (segments[index] === expected) return true;
  }
  return false;
}

function discoverDotDirectoryIncludeRoots(sourceRoots: readonly string[]): string[] {
  const roots: string[] = [];
  for (const sourceRoot of sourceRoots) collectDotDirectories(sourceRoot, roots);
  return roots;
}

function collectDotDirectories(directory: string, roots: string[]): void {
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (ignoredDirectory(entry.name)) continue;
    const child = resolve(directory, entry.name);
    if (isDotDirectory(entry.name)) roots.push(child);
    collectDotDirectories(child, roots);
  }
}

function ignoredDirectory(name: string): boolean {
  return name === "node_modules" || name === "dist" || name === ".git" || name === ".vize-baseline";
}

function isDotDirectory(name: string): boolean {
  return name.startsWith(".") && name !== "." && name !== "..";
}

function isInsideOrEqual(root: string, target: string): boolean {
  const path = relative(root, target);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}

function sourceIncludeGlobs(root: string): string[] {
  return [
    `${root}/**/*.ts`,
    `${root}/**/*.tsx`,
    `${root}/**/*.mts`,
    `${root}/**/*.cts`,
    `${root}/**/*.js`,
    `${root}/**/*.jsx`,
    `${root}/**/*.mjs`,
    `${root}/**/*.cjs`,
    `${root}/**/*.json`,
  ];
}
