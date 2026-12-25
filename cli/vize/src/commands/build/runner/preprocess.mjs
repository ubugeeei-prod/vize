// Compile `<style lang="scss|sass|less|stylus">` blocks with the project's own
// preprocessor, resolved from each SFC's directory as a bundler would.
// stdin: [{ file, lang, source }]; stdout: one result per job, in order.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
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
      if (name === "sass-embedded") return embeddedSass(require);
      const loaded = require(name);
      return { name, tool: loaded.default ?? loaded };
    } catch (error) {
      if (error?.code !== "MODULE_NOT_FOUND") throw error;
    }
  }
  return null;
}

/** The nearest directory above `file` with a `name` manifest. */
function packageRoot(file, name) {
  for (let dir = dirname(file); dir !== dirname(dir); dir = dirname(dir)) {
    try {
      if (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name === name) return dir;
    } catch {
      // No manifest here; keep walking up.
    }
  }
  throw new Error(`no ${name} package.json above ${file}`);
}

/**
 * `sass-embedded` without loading it: its JavaScript host is hundreds of
 * modules, while the Dart compiler it drives speaks a small protocol that
 * this script can speak itself. The package's own `compiler-path.js` names
 * the compiler, so the executable is the one the package would run. `tool`
 * loads the package only when the direct route is unavailable.
 */
function embeddedSass(require) {
  const main = require.resolve("sass-embedded");
  let command;
  try {
    const root = packageRoot(main, "sass-embedded");
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    const major = Number(String(manifest["protocol-version"] ?? "").split(".")[0]);
    if (major === 2 || major === 3) {
      // `main` is `dist/lib/index.js`; the compiler lookup sits beside it.
      command = require(join(dirname(main), "src", "compiler-path.js")).compilerCommand;
    }
  } catch {
    command = undefined;
  }
  let tool;
  return {
    name: "sass-embedded",
    direct: Array.isArray(command) && command.length > 0 ? command : undefined,
    get tool() {
      if (tool === undefined) {
        const loaded = require("sass-embedded");
        tool = loaded.default ?? loaded;
      }
      return tool;
    },
  };
}

// --- The embedded Sass protocol, as far as a string compile needs it -------
// https://github.com/sass/sass/blob/main/spec/embedded-protocol.md
// Each packet is a varint length, a varint compilation id, then a protobuf
// message. The request carries what `sass-embedded`'s `compileString` sends
// for these options; fields at their default value are left out, as protobuf
// does.

/** The compiler could not be driven directly; the block falls back to the package. */
class DirectFailure extends Error {}

function varint(value) {
  const bytes = [];
  while (value > 0x7f) {
    bytes.push((value & 0x7f) | 0x80);
    value = Math.floor(value / 128);
  }
  bytes.push(value);
  return Buffer.from(bytes);
}

const bytesField = (field, payload) =>
  Buffer.concat([varint((field << 3) | 2), varint(payload.length), payload]);
const varintField = (field, value) => Buffer.concat([varint(field << 3), varint(value)]);

/** `[value, next offset]`, or `null` when `buffer` ends first. */
function readVarint(buffer, offset) {
  let value = 0;
  let scale = 1;
  let byte;
  do {
    if (offset >= buffer.length) return null;
    byte = buffer[offset++];
    value += (byte & 0x7f) * scale;
    scale *= 128;
  } while (byte & 0x80);
  return [value, offset];
}

/** A protobuf message's fields: number to the list of varints or byte runs. */
function fields(buffer) {
  const out = new Map();
  let offset = 0;
  while (offset < buffer.length) {
    const key = readVarint(buffer, offset);
    if (key === null) throw new DirectFailure("truncated message");
    offset = key[1];
    let value;
    switch (key[0] & 7) {
      case 0: {
        const read = readVarint(buffer, offset);
        if (read === null) throw new DirectFailure("truncated varint");
        [value, offset] = read;
        break;
      }
      case 2: {
        const length = readVarint(buffer, offset);
        if (length === null) throw new DirectFailure("truncated length");
        value = buffer.subarray(length[1], length[1] + length[0]);
        offset = length[1] + length[0];
        break;
      }
      case 1:
        offset += 8;
        continue;
      case 5:
        offset += 4;
        continue;
      default:
        throw new DirectFailure("unknown wire type");
    }
    const list = out.get(key[0] >>> 3);
    if (list === undefined) out.set(key[0] >>> 3, [value]);
    else list.push(value);
  }
  return out;
}

const field = (message, number) => message.get(number)?.[0];

/** One `--embedded` compiler process, with many compilations in flight. */
class DirectSass {
  constructor(command) {
    this.pending = new Map();
    this.nextId = 1;
    this.input = Buffer.alloc(0);
    this.failed = null;
    const [executable, ...args] = command;
    if (/\.(bat|cmd)$/i.test(executable)) {
      this.failed = new DirectFailure("the compiler needs a shell");
      return;
    }
    // The command's directory as cwd, as `sass-embedded` does.
    this.child = spawn(executable, [...args, "--embedded"], {
      cwd: dirname(executable),
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
    });
    this.child.on("error", (error) => this.fail(error.message));
    this.child.on("exit", () => this.fail("the compiler exited"));
    this.child.stdin.on("error", (error) => this.fail(error.message));
    this.child.stdout.on("data", (chunk) => this.receive(chunk));
  }

  compile(source, { syntax, url, loadPaths }) {
    if (this.failed) return Promise.reject(this.failed);
    const id = this.nextId++;
    const input = [bytesField(1, Buffer.from(source)), bytesField(2, Buffer.from(url.toString()))];
    if (syntax === "indented") input.push(varintField(3, 1));
    const request = Buffer.concat([
      bytesField(2, Buffer.concat(input)),
      ...loadPaths.map((path) => bytesField(6, bytesField(1, Buffer.from(resolve(path))))),
      varintField(13, 1),
    ]);
    const payload = Buffer.concat([varint(id), bytesField(2, request)]);
    return new Promise((done, reject) => {
      this.pending.set(id, { done, reject });
      this.child.stdin.write(Buffer.concat([varint(payload.length), payload]));
    });
  }

  receive(chunk) {
    this.input = this.input.length === 0 ? chunk : Buffer.concat([this.input, chunk]);
    try {
      for (;;) {
        const length = readVarint(this.input, 0);
        if (length === null || this.input.length < length[1] + length[0]) return;
        const packet = this.input.subarray(length[1], length[1] + length[0]);
        this.input = this.input.subarray(length[1] + length[0]);
        const id = readVarint(packet, 0);
        if (id === null) throw new DirectFailure("missing compilation id");
        this.dispatch(id[0], fields(packet.subarray(id[1])));
      }
    } catch (error) {
      this.fail(error.message);
    }
  }

  dispatch(id, outbound) {
    if (outbound.has(3) || outbound.has(8)) return; // log event, version response
    const response = field(outbound, 2);
    const job = this.pending.get(id);
    if (response === undefined || job === undefined) {
      throw new DirectFailure("unexpected message from the compiler");
    }
    this.pending.delete(id);
    const result = fields(response);
    const success = field(result, 2);
    if (success !== undefined) {
      job.done((field(fields(success), 1) ?? Buffer.alloc(0)).toString("utf8"));
      return;
    }
    const failure = field(result, 3);
    if (failure === undefined) throw new DirectFailure("empty compile response");
    const parts = fields(failure);
    const message = (field(parts, 1) ?? Buffer.alloc(0)).toString("utf8");
    const error = Object.assign(new Error(message), { sassMessage: message });
    const span = field(parts, 2);
    const start = span === undefined ? undefined : field(fields(span), 2);
    if (start !== undefined) {
      const location = fields(start);
      error.span = { start: { line: field(location, 2) ?? 0, column: field(location, 3) ?? 0 } };
    }
    job.reject(error);
  }

  fail(reason) {
    this.failed ??= new DirectFailure(reason);
    // A compiler left running would keep this process alive.
    if (this.child && this.child.exitCode === null) this.child.kill();
    for (const job of this.pending.values()) job.reject(this.failed);
    this.pending.clear();
  }

  dispose() {
    this.child?.stdin.end();
  }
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

function sassCompiler(loaded) {
  const { name, tool } = loaded;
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

/** One protocol client per compiler executable; `null` once it has failed. */
const directs = new Map();

async function compileSass(loaded, source, options) {
  if (loaded.direct) {
    const key = loaded.direct.join("\0");
    let direct = directs.get(key);
    if (direct === undefined) {
      direct = new DirectSass(loaded.direct);
      directs.set(key, direct);
    }
    if (direct !== null) {
      try {
        return await direct.compile(source, options);
      } catch (error) {
        if (!(error instanceof DirectFailure)) throw error;
        directs.set(key, null);
      }
    }
  }
  const compiler = await sassCompiler(loaded);
  if (typeof compiler.compileStringAsync === "function") {
    return (await compiler.compileStringAsync(source, options)).css;
  }
  return compiler.compileString(source, options).css;
}

async function compile(loaded, { file, lang, source }) {
  const dir = dirname(file);
  if (lang === "scss" || lang === "sass") {
    return compileSass(loaded, source, {
      syntax: lang === "sass" ? "indented" : "scss",
      url: pathToFileURL(file),
      loadPaths: [dir],
    });
  }
  // `tool` is read only here: for `sass-embedded` it loads the package.
  const { tool } = loaded;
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
    if (loaded?.name !== "sass-embedded") return false;
    return Boolean(loaded.direct) || typeof loaded.tool.initAsyncCompiler === "function";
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
  results.push(pending);
  if (!isConcurrent(job)) await pending;
}
const settled = await Promise.all(results);
for (const direct of directs.values()) direct?.dispose();
for (const compiler of compilers.values()) {
  try {
    await (await compiler).dispose();
  } catch {
    // A compiler that failed to start has nothing to release; its blocks
    // already carry the error.
  }
}
process.stdout.write(JSON.stringify(settled));
