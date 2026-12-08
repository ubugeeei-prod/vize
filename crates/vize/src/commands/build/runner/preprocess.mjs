// Compile `<style lang="scss|sass|less|stylus">` blocks with the project's own
// preprocessor, resolved from each SFC's directory as a bundler would.
// stdin: [{ file, lang, source }]; stdout: one result per job, in order.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";

const PACKAGES = {
  scss: ["sass", "sass-embedded"],
  sass: ["sass", "sass-embedded"],
  less: ["less"],
  stylus: ["stylus"],
  styl: ["stylus"],
};

function resolveTool(file, names) {
  const require = createRequire(file);
  for (const name of names) {
    try {
      const loaded = require(name);
      return { name, tool: loaded.default ?? loaded };
    } catch (error) {
      if (error?.code !== "MODULE_NOT_FOUND") throw error;
    }
  }
  return null;
}

// Node resolves a bare request from the requiring file's directory alone, so
// the blocks of one directory share a lookup; without this every block walks
// the `node_modules` chain again.
const resolved = new Map();

function load(file, names) {
  const key = `${dirname(file)}\0${names.join("\0")}`;
  let entry = resolved.get(key);
  if (entry === undefined) {
    try {
      entry = { value: resolveTool(file, names) };
    } catch (error) {
      entry = { error };
    }
    resolved.set(key, entry);
  }
  if ("error" in entry) throw entry.error;
  return entry.value;
}

// One long-lived compiler per Sass package. `sass-embedded` otherwise starts
// a new Dart process for every `compileString` call, which costs tens of
// milliseconds per block; the compiler API keeps one process for the build.
// `sass-embedded` gets the async compiler, so the Dart process works on every
// block at once instead of one round trip at a time; the JavaScript `sass`
// keeps the sync one, which is its faster API. Output and errors are the
// same as the package-level `compileString`.
const compilers = new Map();

function sassCompiler({ name, tool }) {
  let compiler = compilers.get(tool);
  if (compiler === undefined) {
    if (name === "sass-embedded" && typeof tool.initAsyncCompiler === "function") {
      compiler = tool.initAsyncCompiler();
    } else if (typeof tool.initCompiler === "function") {
      compiler = tool.initCompiler();
    } else {
      return tool;
    }
    compilers.set(tool, compiler);
  }
  return compiler;
}

async function compileSass(loaded, source, options) {
  const compiler = await sassCompiler(loaded);
  if (typeof compiler.compileStringAsync === "function") {
    return (await compiler.compileStringAsync(source, options)).css;
  }
  return compiler.compileString(source, options).css;
}

async function compile(loaded, { file, lang, source }) {
  const { tool } = loaded;
  const dir = dirname(file);
  if (lang === "scss" || lang === "sass") {
    return compileSass(loaded, source, {
      syntax: lang === "sass" ? "indented" : "scss",
      url: pathToFileURL(file),
      loadPaths: [dir],
    });
  }
  if (lang === "less") {
    return (await tool.render(source, { filename: file, paths: [dir] })).css;
  }
  return tool(source).set("filename", file).include(dir).render();
}

/** Block-relative, 1-based position of a preprocessor error. */
function position(lang, error) {
  if (error?.span?.start) {
    return { line: error.span.start.line + 1, column: error.span.start.column + 1 };
  }
  if (lang === "less" && typeof error?.line === "number") {
    return { line: error.line, column: (error.column ?? 0) + 1 };
  }
  if (typeof error?.lineno === "number") {
    return { line: error.lineno, column: error.column ?? 1 };
  }
  return {};
}

/** Whether `job` compiles on the async `sass-embedded` compiler. */
function isConcurrent(job) {
  if (job.lang !== "scss" && job.lang !== "sass") return false;
  try {
    const loaded = load(job.file, PACKAGES[job.lang]);
    return loaded?.name === "sass-embedded" && typeof loaded.tool.initAsyncCompiler === "function";
  } catch {
    return false;
  }
}

async function run(job) {
  const names = PACKAGES[job.lang];
  try {
    const loaded = load(job.file, names);
    return loaded ? { css: await compile(loaded, job) } : { missing: names[0] };
  } catch (error) {
    const message = String(error?.sassMessage ?? error?.message ?? error).split("\n")[0];
    return { error: { message, ...position(job.lang, error) } };
  }
}

// Sass blocks on the async compiler run together; every other block runs on
// its own, in order, as before. Results keep the job order.
const jobs = JSON.parse(readFileSync(0, "utf8"));
const results = [];
for (const job of jobs) {
  const pending = run(job);
  results.push(isConcurrent(job) ? pending : await pending);
}
const settled = await Promise.all(results);
for (const compiler of compilers.values()) {
  try {
    await (await compiler).dispose();
  } catch {
    // A compiler that failed to start has nothing to release; its blocks
    // already carry the error.
  }
}
process.stdout.write(JSON.stringify(settled));
