import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, matchesGlob, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { javascriptRoots, rustRoots } from "../../repository-layout.ts";
import { retiredToolingDrift, retiredToolingLedgerTest } from "../../retired-tooling-languages.ts";
import { cacheInputs } from "../../../config/vite-plus/task-inputs.ts";
import {
  mergeOnlyToolingTests,
  toolingTestScopes,
  toolingTypecheckProjects,
} from "../../../config/vite-plus/tooling-test-scopes.ts";
import { changedPaths } from "./plan-source-checks.ts";
import { toolingProductSelection, toolingSourceConeIdentity } from "./tooling-product-inputs.ts";
import {
  toolingLeadSteps,
  toolingShardMatrix,
  toolingShards,
  toolingTestFiles,
} from "./tooling-test-shards.ts";
import { nativeSetupCaptureRequired, toolingChecksRequired } from "./native-setup-capture.mjs";
import { nativeSsrCaptureRequired } from "./native-ssr-capture.ts";
import { nativeScopedCaptureRequired } from "./native-scoped-capture.ts";

import { nativeVaporCaptureRequired } from "./native-vapor-capture.mjs";
import { nativeAttributeValues7502CaptureRequired } from "./native-attribute-values-7502-capture.mjs";
import { isVOnCorpusInput, V_ON_GATE } from "../next/lib/v-on-corpus.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const globalInputs = [...cacheInputs.workspace, "pnpm-workspace.yaml"];
const matchesAny = (path, patterns) => patterns.some((pattern) => matchesGlob(path, pattern));

export { toolingTestFiles };

// One planning pass reads a fixed checkout, but every candidate test walks the
// shared helpers again. Memoize reads and file checks for the pass only:
// direct callers and later passes always see the current files.
let checkout = null;
function readSource(cwd, file) {
  const key = join(cwd, file);
  if (!checkout) return readFileSync(key, "utf8");
  if (!checkout.sources.has(key)) checkout.sources.set(key, readFileSync(key, "utf8"));
  return checkout.sources.get(key);
}
function isFile(cwd, file) {
  const key = join(cwd, file);
  const probe = () => existsSync(key) && statSync(key).isFile();
  if (!checkout) return probe();
  if (!checkout.files.has(key)) checkout.files.set(key, probe());
  return checkout.files.get(key);
}

// Node ESM loads a relative specifier as that exact file and tooling tests
// register no loaders, so an extensionless or `.vue` specifier naming nothing
// in the checkout is generated SFC or project text, not a module. A missing
// loadable module may be generated, so it stays unresolved.
const nodeLoadable = (specifier) =>
  /\.(?:[cm]?[jt]sx?|json|node|wasm)$/u.test(specifier.split("/").at(-1) ?? "");

// Add every literal local import, including transitive helpers, to the input
// set. Unresolved imports restore broad inputs rather than making a skip safe.
export function localImportInputs(file, cwd = root, visited = new Set(), typed = false) {
  if (visited.has(file)) return { files: [], complete: true };
  visited.add(file);
  const files = [file];
  let complete = true;
  const source = readSource(cwd, file);
  const imports = typed
    ? /\b(?:from\s*|import\s*(?:\(\s*)?|require\s*\(\s*)["']([^"']+)["']/g
    : /\b(?:from\s*|import\s*(?:\(\s*)?)["']([^"']+)["']/g;
  for (const [, specifier] of source.matchAll(imports)) {
    if (!specifier.startsWith(".")) continue;
    const literal = relative(cwd, resolve(cwd, dirname(file), specifier));
    if (!typed && !nodeLoadable(specifier) && !existsSync(join(cwd, literal))) continue;
    if (literal.startsWith("..")) {
      complete = false;
      continue;
    }
    const candidates = typed ? typeImportCandidates(literal) : [literal];
    const dependency = candidates.find((candidate) => isFile(cwd, candidate));
    if (typed) files.push(...candidates);
    if (literal.startsWith("..") || !dependency) {
      complete = false;
      continue;
    }
    if (typed && !/\.(?:[cm]?[jt]sx?|json)$/u.test(dependency)) continue;
    const child = localImportInputs(dependency, cwd, visited, typed);
    files.push(...child.files);
    complete &&= child.complete;
  }
  // Nonliteral imports cannot establish a complete dependency closure.
  if (/\bimport\s*\(\s*[^"'\s]/.test(source)) complete = false;
  return { files, complete };
}

// Follow the same literal closure, including TS source behind emitted .js
// specifiers. Retain missing candidates so new/deleted dependencies select it.
function typeImportCandidates(file) {
  const replacements = {
    ".js": [".ts", ".tsx", ".d.ts"],
    ".mjs": [".mts", ".d.mts"],
    ".cjs": [".cts", ".d.cts"],
  };
  const extension = /\.[^/.]+$/u.exec(file)?.[0];
  if (extension)
    return [
      ...(replacements[extension] ?? []).map((suffix) => file.slice(0, -extension.length) + suffix),
      file,
    ];
  return [
    file,
    ...[".ts", ".tsx", ".d.ts", ".js", ".mjs", ".cts", ".json"].flatMap((suffix) => [
      file + suffix,
      `${file}/index${suffix}`,
    ]),
  ];
}

export function typeProjectInputs(project, cwd = root, solution = false) {
  const configurations = new Set();
  const active = new Set();
  const cached = new Map();
  const scoped = (...segments) => {
    const file = relative(cwd, resolve(cwd, ...segments));
    if (file.startsWith("..")) throw new Error("type project escapes checkout");
    return file;
  };
  const read = (file) => {
    if (active.has(file)) throw new Error(`cyclic type project: ${file}`);
    if (cached.has(file)) return cached.get(file);
    active.add(file);
    configurations.add(file);
    const config = JSON.parse(readFileSync(join(cwd, file), "utf8"));
    let inherited = {};
    if (config.extends) {
      const parents = Array.isArray(config.extends) ? config.extends : [config.extends];
      for (const parent of parents) {
        if (typeof parent !== "string" || !parent.startsWith("."))
          throw new Error("unresolved type project extends");
        const target = scoped(dirname(file), parent);
        inherited = { ...inherited, ...read(target.endsWith(".json") ? target : `${target}.json`) };
      }
    }
    for (const key of ["include", "exclude", "files"]) {
      if (config[key] === undefined) continue;
      if (!Array.isArray(config[key]) || config[key].some((value) => typeof value !== "string"))
        throw new Error(`invalid ${key}`);
      inherited[key] = config[key].map((value) => scoped(dirname(file), value));
    }
    active.delete(file);
    cached.set(file, inherited);
    return inherited;
  };
  try {
    if (solution) {
      const config = JSON.parse(readFileSync(join(cwd, project), "utf8"));
      if (!Array.isArray(config.references) || !config.references.length)
        throw new Error("missing solution references");
      const projects = config.references.map(({ path }) => {
        if (typeof path !== "string") throw new Error("invalid solution reference");
        const target = scoped(dirname(project), path);
        return typeProjectInputs(
          target.endsWith(".json") ? target : `${target}/tsconfig.json`,
          cwd,
        );
      });
      return (file) => file === project || projects.some((matches) => matches(file));
    }
    const config = read(project);
    const includes = config.include ?? (config.files ? [] : [`${dirname(project)}/**/*`]);
    const excludes = config.exclude ?? ["**/node_modules/**"];
    const roots = new Set(config.files ?? []);
    const eligible = (file) =>
      /\.(?:[cm]?[jt]sx?|json)$/u.test(file) &&
      matchesAny(file, includes) &&
      !matchesAny(file, excludes);
    const scanned = new Set();
    const walk = (file) => {
      if (scanned.has(file) || !existsSync(join(cwd, file))) return;
      scanned.add(file);
      const entries = readdirSync(join(cwd, file), { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === "node_modules" || entry.name === ".git") continue;
        const child = `${file}/${entry.name}`;
        if (entry.isDirectory() && !matchesAny(child, excludes)) walk(child);
        else if (entry.isFile() && eligible(child)) roots.add(child);
      }
    };
    for (const pattern of includes) {
      const prefix = pattern.split(/[?*[{]/u)[0];
      if (prefix.endsWith("/")) walk(prefix.slice(0, -1));
      else if (existsSync(join(cwd, prefix)) && eligible(prefix)) roots.add(prefix);
    }
    const files = new Set([...configurations, ...roots]);
    const visited = new Set();
    for (const file of roots) {
      if (!existsSync(join(cwd, file))) continue;
      for (const dependency of localImportInputs(file, cwd, visited, true).files)
        files.add(dependency);
    }
    return (file) => files.has(file) || eligible(file);
  } catch {
    // A broken/unavailable project cannot justify skipping its real compiler.
    return () => true;
  }
}

// Prose never runs as code; it is selected only by name like any other path.
export const isProse = (path) => /\.mdx?$/.test(path);
const literal = /(["'`])((?:(?!\1)[^\\\n])*)\1/g;
const segmentRun = /(?:["'`][\w.@*-]+["'`]\s*,\s*)+["'`][\w.@*-]+["'`]/g;
export function proseReferences(source) {
  const references = new Set();
  for (const [, , text] of source.matchAll(literal)) {
    const prefix = text.split("${")[0];
    // A bare wildcard names nothing in particular.
    if (!/^[*./]*$/.test(prefix) && !/\s/.test(prefix)) references.add(prefix);
  }
  // readRepoFile("docs", "content", "guide.md") and path.join segments.
  for (const [run] of source.matchAll(segmentRun))
    references.add([...run.matchAll(/["'`]([^"'`]+)["'`]/g)].map(([, part]) => part).join("/"));
  return [...references];
}
export function readsProse(path, sources) {
  return sources.some((references) =>
    references.some((reference) => {
      const directory = reference.replace(/\/+$/, "");
      // A multi-segment name may be relative to a joined root (docs/, a
      // package directory), so it also matches as a path suffix or segment.
      const nested =
        directory.includes("/") &&
        !directory.startsWith(".") &&
        (path.endsWith(`/${directory}`) || path.includes(`/${directory}/`));
      return (
        path === directory ||
        path.startsWith(`${directory}/`) ||
        nested ||
        (reference.includes("*") && matchesGlob(path, reference))
      );
    }),
  );
}

// A module that most tests share (an LSP launcher, the task catalog) may walk a
// whole top-level tree for its own bookkeeping. Such a one-segment reference in
// a widely shared helper says nothing about what any one test exercises; the
// same reference in a test or a narrow helper still selects it.
export const SHARED_HELPER_IMPORTERS = 10;
// These source-built campaigns run in nightly Full qualification (merge tier),
// not on the PR critical path.
// Their selector audits stay available through `includeDedicated`.
export const dedicatedPrToolingTests = [
  "tests/tooling/content-mapper-instance-globals-10617.test.ts",
];
// An import specifier or a call argument naming the entry: `createRequire(…)(…)`,
// `path.join(root, …)` and `new URL(…)` load or read it as `require(…)` does.
const localNativeRuntimeImport =
  /(?:\b(?:from|import)\s*["'][^"']*ffi\/node\/index\.js["']|[(,]\s*["'][^"']*ffi\/node\/index\.js["']|\.artifacts\/native\/)/u;
// Without `nativePath`, the TypeScript plugin's provider resolves `@vizejs/native`, so
// importing or requiring its entry loads the addon. Its CJS chain is outside the import
// closure; only a load counts, not the path listed as data.
const typescriptPluginRuntimeLoad =
  /(?:\b(?:from|import)\s*\(?\s*|(?:\brequire|\))\s*\(\s*(?:[\w$.]+\s*\([^"'()]*)?)["'][^"']*typechecker\/adapters\/typescript-plugin\/index\.cjs["']/u;
const workspaceNativePackageImport =
  /\b(?:from\s*|import\s*(?:\(\s*)?|require\s*\(\s*)["']@vizejs\/native["']/u;
// Runs the workspace CLI from a packed consumer, so no import names the addon. Without a
// build the CLI loads the published binding, which is older than the options it passes.
const nativeBuildRequiredTests = new Set(["tests/tooling/vite-plus-fast-path.test.ts"]);
const nativeBuildExemptTests = new Set([
  // Calls the build coordinator with a fully controlled runner; it validates
  // commands without consuming the real workspace addon/artifacts.
  "tests/tooling/native-smoke-workflow.test.ts",
  // Creates the TypeScript plugin only with a fixture `nativePath` provider.
  "tests/tooling/vscode-typescript-vue-plugin-types.test.ts",
]);
const topLevelOnly = (reference) => !reference.replace(/\/[*/]*$/, "").includes("/");
const globReference = (reference) => /[*?{}[\]]/u.test(reference);
const namesFile = (reference) => /\.[A-Za-z0-9]+$/u.test(reference.split("/").at(-1) ?? "");
// Third-party sources reached through a relative import (a vendored compiler,
// a package entry) never encode which repository paths a test reads.
const thirdPartySource = (member) => member.split("/").includes("node_modules");
// Task configuration modules are data: their globs and directories describe
// task inputs and commands, not files their importers read. Exact file names
// in them still select.
const configurationData = (member) => member.startsWith(".x/config/");
// The folder table is data too. A test or a narrow helper that asks it for the
// Rust or the JavaScript packages reads all of their folders.
const folderTable = ".x/support/repository-layout.ts";
const tableReferences = (source) => [
  ...(/\b(?:in)?(?:[rR]ust|[pP]roduct)(?:Roots|Package)/u.test(source) ? rustRoots : []),
  ...(/\b(?:in)?(?:[jJ]avascript|[pP]roduct)(?:Roots|Package)/u.test(source)
    ? javascriptRoots
    : []),
];

// The role folders have everyday names: a lone "compiler" is a word unless the
// source joins it to a path.
const roleWords = new Set([...rustRoots, ...javascriptRoots].map((root) => root.split("/")[0]));
const joinedWord = (source, word) =>
  new RegExp(`\\b(?:join|resolve)\\([^()]*["'\`]${word}["'\`]\\s*,?\\s*\\)`, "u").test(source);

/** Repository path references that can show what a closure member reads. */
export function memberReferences(member, source, importers) {
  if (thirdPartySource(member) || member === folderTable) return [];
  const found = proseReferences(source).filter(
    (reference) => !roleWords.has(reference) || joinedWord(source, reference),
  );
  // File-backed observers are loaded relative to their owner, including through shared helpers.
  const urls =
    /\bnew\s+URL\(\s*(["'`])(\.\.?\/[^"'\x60\\\r\n?#]+)\1\s*,\s*import\.meta\.url\s*,?\s*\)/gu;
  for (const [, , specifier] of source.matchAll(urls)) {
    if (!namesFile(specifier) || specifier.includes("${")) continue;
    const input = posix.join(posix.dirname(member), specifier);
    if (!input.startsWith("../")) found.push(input);
  }
  if (configurationData(member))
    return found.filter((reference) => !globReference(reference) && namesFile(reference));
  return importers > SHARED_HELPER_IMPORTERS
    ? found.filter((reference) => !topLevelOnly(reference) && !globReference(reference))
    : [...found, ...tableReferences(source)];
}

export function planToolingTests(paths, options = {}) {
  if (checkout) return planToolingTestsInCheckout(paths, options);
  checkout = { sources: new Map(), files: new Map() };
  try {
    return planToolingTestsInCheckout(paths, options);
  } finally {
    checkout = null;
  }
}

function planToolingTestsInCheckout(
  paths,
  { tier = "pr", cwd = root, includeDedicated = false } = {},
) {
  if (!["pr", "merge"].includes(tier)) throw new Error("tier must be pr or merge");
  // Tests can reference the owning manifest without naming its generated shell or driver.
  const owners = paths.flatMap((path) => {
    const script =
      /^(?:\.x\/config\/pkl\/scripts\/)?\.github\/scripts\/workflows\/([\w-]+)\//u.exec(path);
    if (script && script[1] !== "shared") return [".github/workflows/" + script[1] + ".yml"];
    const moved = /^\.x\/ci\/workflows\/([\w-]+)\//u.exec(path);
    if (moved) return [".github/workflows/" + moved[1] + ".yml"];
    const definition =
      /^\.x\/config\/pkl\/(?:workflows\/[^/]+\/([\w-]+)\.pkl|parts\/([\w-]+)\/)/u.exec(path);
    return definition ? [".github/workflows/" + (definition[1] ?? definition[2]) + ".yml"] : [];
  });
  paths = [...new Set([...paths, ...owners])];
  const files = toolingTestFiles(cwd);
  const mergeOnly = new Set(mergeOnlyToolingTests);
  const dedicated = new Set(dedicatedPrToolingTests);
  const code = paths.filter((path) => !isProse(path));
  const unknown =
    paths.length === 0 ||
    code.some((path) => !matchesAny(path, [...cacheInputs.tooling, ...globalInputs]));
  const global = code.some(
    (path) =>
      matchesAny(path, globalInputs) ||
      /^(?:\.github\/(?:scripts\/workflows\/shared|actions\/stage-workflow-scripts)\/|\.x\/config\/pkl\/(?:Actions|ShellScript)\.pkl$|\.x\/ci\/lib\/(?:scripts\/|(?:Actions|ShellScript)\.pkl$))/u.test(
        path,
      ),
  );
  const candidates = files.filter(
    (file) => tier === "pr" && !mergeOnly.has(file) && (includeDedicated || !dedicated.has(file)),
  );
  const closures = new Map(candidates.map((file) => [file, localImportInputs(file, cwd)]));
  const importers = new Map();
  for (const { files: members } of closures.values())
    for (const member of members) importers.set(member, (importers.get(member) ?? 0) + 1);
  const referenceCache = new Map();
  const references = (member) => {
    if (!referenceCache.has(member)) {
      const source = thirdPartySource(member) ? "" : readSource(cwd, member);
      referenceCache.set(member, memberReferences(member, source, importers.get(member) ?? 0));
    }
    return referenceCache.get(member);
  };
  // A retired-language file arriving or leaving anywhere, even outside every
  // tooling input, can break the ledger ratchet (#8840).
  const ledgerDrift = retiredToolingDrift(code, cwd);
  const typeProjects = new Map(
    toolingTypecheckProjects
      .filter(({ test }) => !unknown && !global && candidates.includes(test))
      .map(({ test, project, solution }) => [test, typeProjectInputs(project, cwd, solution)]),
  );
  const tests = files.filter((file) => {
    if (tier === "merge") return true;
    if (mergeOnly.has(file)) return false;
    if (dedicated.has(file) && !includeDedicated) return false;
    if (unknown || global || paths.includes(file)) return true;
    // The natural corpus scans tracked carriers across the checkout, including
    // prose and deleted files; literal import/path inference cannot name them all.
    if (file === V_ON_GATE && paths.some(isVOnCorpusInput)) return true;
    if (ledgerDrift && file === retiredToolingLedgerTest) return true;
    if (typeProjects.has(file) && paths.some(typeProjects.get(file))) return true;
    const imports = closures.get(file);
    if (paths.some((path) => imports.files.includes(path))) return true;
    const product = toolingProductSelection(file, paths, () => ({
      complete: imports.complete,
      files: imports.files,
      identity: toolingSourceConeIdentity(cwd, imports.files),
      references: imports.files.flatMap(references),
    }));
    if (product.required) return true;
    // A declared scope is curated: its inputs decide, and an incomplete closure
    // keeps that scope's broad inputs.
    const scope = toolingTestScopes.find((entry) => matchesAny(file, entry.tests));
    const inputs =
      scope &&
      (!typeProjects.has(file) || !imports.complete) &&
      (imports.complete ? cacheInputs[scope.input] : cacheInputs.tooling);
    if (inputs && product.paths.some((path) => matchesAny(path, inputs))) return true;
    // Otherwise a test depends on its import closure and on every repository
    // path its sources name: a file, a directory above it or a glob over it.
    const sources = imports.files.map(references);
    return product.paths.some((path) => readsProse(path, sources));
  });
  // The native addon is expensive to rebuild in every isolated worker. Keep
  // the default fail-closed task for full T1, while the PR tier builds it only
  // in shards whose discovered local import closure names the runtime entry.
  const nativeBuildTests =
    tier === "pr"
      ? tests.filter((file) => {
          if (nativeBuildExemptTests.has(file)) return false;
          if (nativeBuildRequiredTests.has(file)) return true;
          const imports = closures.get(file);
          return imports?.files.some((input) => {
            const source = readSource(cwd, input);
            return (
              localNativeRuntimeImport.test(source) ||
              typescriptPluginRuntimeLoad.test(source) ||
              (!input.startsWith("tests/tooling/") && workspaceNativePackageImport.test(source))
            );
          });
        })
      : [];
  return {
    version: 1,
    tier,
    tests,
    nativeBuildTests,
    totalTests: files.length,
    deferredTests: tier === "merge" ? 0 : files.filter((file) => mergeOnly.has(file)).length,
    dedicatedTests: tier === "merge" ? 0 : files.filter((file) => dedicated.has(file)).length,
    reason:
      tier === "merge"
        ? "full merge suite"
        : unknown
          ? "unknown inputs: broad PR suite"
          : global
            ? "shared task or dependency inputs"
            : "import closures and named repository paths",
  };
}

export function writeToolingPlan(plan, output) {
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(plan, null, 2)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [base, head, ...options] = process.argv.slice(2);
  if (![base, head].every((sha) => /^[0-9a-f]{40}$/.test(sha ?? ""))) {
    throw new Error("expected full base and head commit SHAs");
  }
  let tier = "pr";
  let output = "target/tooling-test-plan.json";
  let githubOutput = false;
  for (let index = 0; index < options.length; index += 1) {
    if (options[index] === "--tier") tier = options[++index];
    else if (options[index] === "--output") output = options[++index];
    else if (options[index] === "--github-output") githubOutput = true;
    else throw new Error(`unknown option: ${options[index]}`);
  }
  const paths = /^0+$/.test(base) ? [] : changedPaths(base, head, root);
  const capturePaths = /^0+$/.test(base) ? [".github/workflows/check.yml"] : paths;
  // Matrix entry 1 also runs these captures; packing reserves their measured time there.
  const plan = {
    ...planToolingTests(paths, { tier }),
    leadSteps: toolingLeadSteps(tier, {
      "native-ssr-capture":
        nativeSsrCaptureRequired(capturePaths) || nativeScopedCaptureRequired(capturePaths),
      "native-setup-capture": nativeSetupCaptureRequired(paths),
      "native-vapor-capture": nativeVaporCaptureRequired(capturePaths),
      "native-attribute-values-7502-capture":
        nativeAttributeValues7502CaptureRequired(capturePaths),
    }),
  };
  writeToolingPlan(plan, output);
  if (githubOutput && process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `tooling=${toolingChecksRequired(plan, paths) || nativeSsrCaptureRequired(capturePaths) || nativeVaporCaptureRequired(capturePaths) || nativeScopedCaptureRequired(capturePaths) || nativeAttributeValues7502CaptureRequired(capturePaths)}\nnative-vapor-capture=${nativeVaporCaptureRequired(capturePaths)}\nnative-setup-capture=${nativeSetupCaptureRequired(paths)}\nnative-ssr-capture=${nativeSsrCaptureRequired(capturePaths) || nativeScopedCaptureRequired(capturePaths)}\nnative-attribute-values-7502-capture=${nativeAttributeValues7502CaptureRequired(capturePaths)}\ntooling-matrix=${JSON.stringify(toolingShardMatrix(plan))}\n`,
    );
  }
  const shards = toolingShards(plan).map(({ testMs }) => Math.round(testMs / 1000));
  const message = `Tooling tests: ${plan.tests.length}/${plan.totalTests}; ${plan.deferredTests} deferred to T1; ${plan.dedicatedTests} run nightly in Full qualification; ${plan.reason}; ${shards.length} shard(s), estimated test seconds ${shards.join("/")}.\n`;
  process.stdout.write(message);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, message);
}
