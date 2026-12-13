// Answers Tailwind CSS design-system queries for vize's Tailwind lint rules.
//
// Vize starts this script with `node --input-type=module -e` and speaks one
// JSON object per line over stdin/stdout. Each request names a CSS entry and
// a batch of classes; the reply carries one fact object per class, computed by
// the project's own Tailwind v4 install, so lint results match what Tailwind
// generates. Nothing here is bundled with Tailwind: a missing or unsupported
// install is reported back instead of guessed.
import { readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, resolve } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const SUPPORTED_MAJOR = 4;
const systems = new Map();

class Failure extends Error {
  constructor(reason, message, version) {
    super(message);
    this.reason = reason;
    this.version = version;
  }
}

function packageVersion(require) {
  try {
    return JSON.parse(readFileSync(require.resolve("tailwindcss/package.json"), "utf8")).version;
  } catch {
    return null;
  }
}

// `@tailwindcss/node` is usually a dependency of the Vite, PostCSS or CLI
// integration rather than of the project itself.
function resolveNodeIntegration(require) {
  try {
    return require.resolve("@tailwindcss/node");
  } catch {}
  for (const integration of ["@tailwindcss/vite", "@tailwindcss/postcss", "@tailwindcss/cli"]) {
    try {
      return createRequire(require.resolve(integration)).resolve("@tailwindcss/node");
    } catch {}
  }
  return null;
}

function stylesheetPath(id, base) {
  if (id.startsWith(".") || isAbsolute(id)) return resolve(base, id);
  const require = createRequire(resolve(base, "__vize__.css"));
  // A bare package can expose JavaScript and CSS at the same specifier.
  // Prefer its style entry before require.resolve selects the JS entry.
  let manifest;
  try {
    manifest = require.resolve(`${id}/package.json`);
  } catch {}
  if (manifest === undefined) return require.resolve(id);
  const pkg = JSON.parse(readFileSync(manifest, "utf8"));
  const style = pkg.exports?.["."]?.style ?? pkg.style;
  if (typeof style === "string") return resolve(dirname(manifest), style);
  try {
    return require.resolve(id);
  } catch (error) {
    // A CSS-only package without `main`, `exports` or `style` still serves
    // its `index.css`, as Tailwind's own resolver does.
    const index = resolve(dirname(manifest), "index.css");
    if (statSync(index, { throwIfNoEntry: false })?.isFile()) return index;
    throw error;
  }
}

// The loaders `@tailwindcss/node` would provide, for installs without it.
async function loadThroughTailwind(require, css, base) {
  const module = await import(pathToFileURL(require.resolve("tailwindcss")).href);
  const tailwind =
    typeof module.__unstable__loadDesignSystem === "function" ? module : module.default;
  return tailwind.__unstable__loadDesignSystem(css, {
    base,
    async loadStylesheet(id, from) {
      const path = stylesheetPath(id, from);
      return { path, base: dirname(path), content: readFileSync(path, "utf8") };
    },
    async loadModule(id, from) {
      const path = id.startsWith(".")
        ? resolve(from, id)
        : createRequire(resolve(from, "x")).resolve(id);
      const module = await import(pathToFileURL(path).href);
      return { path, base: dirname(path), module: module.default ?? module };
    },
  });
}

async function loadDesignSystem(entry) {
  const require = createRequire(entry);
  const version = packageVersion(require);
  if (version === null) {
    throw new Failure("missing", `tailwindcss is not installed for ${entry}`);
  }
  if (Number.parseInt(version, 10) !== SUPPORTED_MAJOR) {
    throw new Failure(
      "unsupported",
      `tailwindcss ${version} is installed; these rules read the Tailwind v4 design system`,
      version,
    );
  }
  let css;
  try {
    css = readFileSync(entry, "utf8");
  } catch {
    throw new Failure("entry", `cannot read ${entry}`, version);
  }
  const base = dirname(entry);
  const integration = resolveNodeIntegration(require);
  try {
    if (integration !== null) {
      const node = await import(pathToFileURL(integration).href);
      if (typeof node.__unstable__loadDesignSystem === "function") {
        return { version, design: await node.__unstable__loadDesignSystem(css, { base }) };
      }
    }
    return { version, design: await loadThroughTailwind(require, css, base) };
  } catch (error) {
    throw new Failure(
      "load",
      `Tailwind could not load ${entry}: ${error?.message ?? error}`,
      version,
    );
  }
}

async function designSystem(entry) {
  const stamp = statSync(entry, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  const known = systems.get(entry);
  if (known !== undefined && known.stamp === stamp) return known.loaded;
  const loaded = loadDesignSystem(entry);
  systems.set(entry, { stamp, loaded });
  return loaded;
}

// CSS.escape, as Tailwind escapes class selectors.
function escapeClass(value) {
  let result = "";
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    const char = value.charAt(index);
    if (code === 0) result += "�";
    else if (
      (code >= 0x01 && code <= 0x1f) ||
      code === 0x7f ||
      (index === 0 && code >= 0x30 && code <= 0x39) ||
      (index === 1 && code >= 0x30 && code <= 0x39 && value.charCodeAt(0) === 0x2d)
    )
      result += `\\${code.toString(16)} `;
    else if (index === 0 && code === 0x2d && value.length === 1) result += `\\${char}`;
    else if (code >= 0x80 || code === 0x2d || code === 0x5f || /[0-9A-Za-z]/.test(char))
      result += char;
    else result += `\\${char}`;
  }
  return result;
}

// What a class sets: one `context \u0001 property` entry per declaration, where
// the context is the chain of at-rules and selectors with the class's own
// selector written as `&`. Two classes with the same signature override each
// other. `@property` and `@keyframes` registrations are not part of it.
function signature(candidate, nodes) {
  if (!Array.isArray(nodes) || nodes.length === 0) return null;
  const own = `.${escapeClass(candidate)}`;
  const parts = new Set();
  const visit = (node, context) => {
    if (node.kind === "declaration") {
      parts.add(`${context}\u0001${node.property}`);
      return;
    }
    if (node.kind === "rule") {
      const selector = node.selector.split(own).join("&");
      for (const child of node.nodes ?? []) visit(child, `${context}\u0002${selector}`);
      return;
    }
    if (node.kind === "at-rule") {
      if (node.name === "@property" || node.name === "@keyframes") return;
      for (const child of node.nodes ?? [])
        visit(child, `${context}\u0002${node.name} ${node.params}`);
      return;
    }
    for (const child of node.nodes ?? []) visit(child, context);
  };
  for (const node of nodes) visit(node, "");
  const sorted = [...parts].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  return sorted.length === 0 ? null : sorted.join("\u0003");
}

function classFacts(design, classes, canonical) {
  let orders;
  let asts;
  try {
    orders = design.getClassOrder(classes);
    asts = design.candidatesToAst(classes);
  } catch {
    orders = classes.map((name) => {
      try {
        return design.getClassOrder([name])[0];
      } catch {
        return [name, null];
      }
    });
    asts = classes.map((name) => {
      try {
        return design.candidatesToAst([name])[0];
      } catch {
        return [];
      }
    });
  }
  return classes.map((name, index) => {
    const order = orders[index]?.[1];
    const facts = {
      order: order === null || order === undefined ? null : String(order),
      signature: signature(name, asts[index]),
    };
    if (canonical) {
      try {
        facts.canonical = design.canonicalizeCandidates?.([name], { rem: 16 })?.[0] ?? name;
      } catch {
        facts.canonical = name;
      }
    }
    return facts;
  });
}

// Tailwind's own order, as prettier-plugin-tailwindcss sorts: classes Tailwind
// does not know first, then by Tailwind's order, ties in authored order.
function sortClasses(design, classes) {
  return design
    .getClassOrder(classes)
    .map(([name, order], index) => ({ name, order, index }))
    .sort((left, right) => {
      if (left.order === right.order) return left.index - right.index;
      if (left.order === null) return -1;
      if (right.order === null) return 1;
      return left.order < right.order ? -1 : 1;
    })
    .map((entry) => entry.name);
}

async function answer(request) {
  try {
    const { version, design } = await designSystem(request.entry);
    if (Array.isArray(request.lists)) {
      return {
        id: request.id,
        ok: true,
        version,
        sorted: request.lists.map((list) => sortClasses(design, list)),
      };
    }
    // Tailwind added canonicalization in 4.1.15; older 4.x answers without it.
    const canonical =
      request.canonical === true && typeof design.canonicalizeCandidates === "function";
    const facts = classFacts(design, request.classes, canonical);
    if (request.canonical === true && !canonical) {
      for (const [index, name] of request.classes.entries()) facts[index].canonical = name;
    }
    return {
      id: request.id,
      ok: true,
      version,
      canonicalizes: request.canonical === true ? canonical : undefined,
      facts,
    };
  } catch (error) {
    if (error instanceof Failure) {
      return {
        id: request.id,
        ok: false,
        reason: error.reason,
        message: error.message,
        version: error.version ?? null,
      };
    }
    return {
      id: request.id,
      ok: false,
      reason: "load",
      message: String(error?.message ?? error),
      version: null,
    };
  }
}

let queue = Promise.resolve();
createInterface({ input: process.stdin }).on("line", (line) => {
  queue = queue.then(async () => {
    let request;
    try {
      request = JSON.parse(line);
    } catch {
      return;
    }
    process.stdout.write(`${JSON.stringify(await answer(request))}\n`);
  });
});
