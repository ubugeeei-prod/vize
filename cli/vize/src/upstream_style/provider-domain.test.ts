import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { inspect } from "node:util";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  array,
  json,
  keys,
  object,
  parse,
  sha,
  string,
  writeJson,
} from "../../../../tools/ci/workflows/07-upstream-style-products/scripts/literal-style-io.ts";

const installation = string(
  process.env.VIZE_UPSTREAM_DOMAIN_INSTALLATION,
  "actual locked installation",
);
const evidence = string(process.env.VIZE_UPSTREAM_DOMAIN_CONTROLS, "evidence directory");
mkdirSync(evidence, { recursive: true });
const require = createRequire(join(installation, "package.json"));
const provider = fileURLToPath(new URL("./provider.ts", import.meta.url));
function method(receiver: unknown, name: string, args: unknown[]): unknown {
  assert(receiver !== null && (typeof receiver === "object" || typeof receiver === "function"));
  const fn: unknown = Reflect.get(receiver, name);
  assert(typeof fn === "function");
  const output: unknown = Reflect.apply(fn, receiver, args);
  return output;
}
function project(name: string): string {
  const folder = mkdtempSync(join(evidence, name + "-"));
  symlinkSync(join(installation, "node_modules"), join(folder, "node_modules"), "dir");
  return folder;
}
function produced(
  folder: string,
  file: string,
  lang: string,
  source: string,
  entry = provider,
  kind: "compiled" | "failed" = "compiled",
) {
  const request = { file, lang, source };
  const input = join(folder, "request.json");
  const response = join(folder, "response.bin");
  const stdout = join(folder, "stdout.bin");
  const stderr = join(folder, "stderr.bin");
  writeJson(input, request);
  const fds: number[] = [];
  let status: ReturnType<typeof spawnSync>;
  try {
    fds.push(openSync(input, "r"));
    fds.push(openSync(stdout, "w"));
    fds.push(openSync(stderr, "w"));
    writeJson(join(folder, "started.json"), {
      command: process.execPath,
      args: [entry],
      entrySha256: sha(readFileSync(entry)),
      timeoutMs: 10000,
      request,
      response,
    });
    status = spawnSync(process.execPath, [entry], {
      stdio: fds,
      timeout: 10000,
      env: { ...process.env, VIZE_UPSTREAM_RESPONSE_PATH: response },
    });
  } finally {
    for (const fd of fds) closeSync(fd);
  }
  const terminal = {
    status: status.status,
    signal: status.signal,
    error: status.error?.message ?? null,
  };
  writeJson(join(folder, "terminal.json"), terminal);
  const out = readFileSync(stdout);
  const err = readFileSync(stderr);
  let capture: { ok: true; raw: Buffer } | { ok: false; error: unknown };
  try {
    capture = { ok: true, raw: readFileSync(response) };
  } catch (error: unknown) {
    capture = { ok: false, error };
  }
  writeJson(join(folder, "status.json"), {
    ...terminal,
    stdoutSha256: sha(out),
    stderrSha256: sha(err),
    responseSha256: capture.ok ? sha(capture.raw) : null,
    responseError: capture.ok ? null : String(capture.error),
  });
  if (status.error !== undefined) throw status.error;
  assert.equal(status.signal, null);
  assert.equal(status.status, 0, "actual domain entry must exit successfully");
  if (!capture.ok) throw capture.error;
  const raw = capture.raw;
  const packet = keys(
    parse(raw),
    ["schema", "request", "outcome"],
    "entire independent-channel packet",
  );
  assert.equal(packet.schema, "vize-original-upstream-style-v1");
  assert.deepEqual(packet.request, request);
  const outcome = keys(
    packet.outcome,
    ["kind", "provider", kind === "compiled" ? "output" : "error"],
    "complete provider outcome",
  );
  assert.equal(outcome.kind, kind);
  return { outcome, out, err };
}
await test("failed domain entry retains actual status and both streams before missing-response refusal", () => {
  const root = project("failed-entry-control");
  const file = join(root, "entry.vue");
  const fixture = fileURLToPath(new URL("./fixtures/failed-provider-entry.ts", import.meta.url));
  assert.throws(
    () => produced(root, file, "less", ".a {}", fixture),
    /actual domain entry must exit successfully/,
  );
  const status = object(
    parse(readFileSync(join(root, "status.json"))),
    "actual failed child receipt",
  );
  assert.deepEqual(parse(readFileSync(join(root, "terminal.json"))), {
    status: 23,
    signal: null,
    error: null,
  });
  assert.equal(status.status, 23);
  assert.equal(status.signal, null);
  assert.equal(status.error, null);
  assert.equal(status.stdoutSha256, sha(Buffer.from("before failed entry")));
  assert.equal(status.stderrSha256, sha(Buffer.from("complete entry diagnostic")));
  assert.equal(status.responseSha256, null);
  assert.match(string(status.responseError, "explicit missing response"), /ENOENT/);
});
async function lessReference(file: string, source: string) {
  const less: unknown = require("less");
  const pending: unknown = method(less, "render", [
    source,
    {
      filename: file,
      paths: [dirname(file)],
      sourceMap: { outputSourceFiles: true, sourceMapBasepath: dirname(file) + "/" },
    },
  ]);
  const result = object(await Promise.resolve(pending), "whole independently called Less result");
  return {
    css: string(result.css, "CSS"),
    map: string(result.map, "raw map"),
    imports: json(result.imports),
  };
}
function identity(value: unknown, name: string) {
  const row = object(value, "whole actual module identity");
  const tool: unknown = require(name);
  assert(tool !== null && (typeof tool === "object" || typeof tool === "function"));
  assert.deepEqual(row, {
    package: name,
    resolvedEntry: require.resolve(name),
    reportedVersion: Reflect.get(tool, "info") ?? Reflect.get(tool, "version") ?? null,
  });
}
function wholeOutput(
  outcome: Record<string, unknown>,
  file: string,
  expected: { css: string; map: string; imports: unknown },
) {
  const parsed = object(parse(Buffer.from(expected.map)), "independent full map");
  const sources = array(parsed.sources, "all independent sources").map((value) => {
    const raw = string(value, "raw source");
    const resolved = pathToFileURL(resolve(dirname(file), raw)).href;
    return { raw, resolved, entrypoint: resolved === pathToFileURL(file).href };
  });
  assert.deepEqual(outcome.output, {
    css: expected.css,
    sourceMap: { raw: expected.map, association: { kind: "body", sources } },
    reportedDependencies: expected.imports,
  });
  return sources;
}
await test("Less sibling directories sharing an entrypoint prefix retain the actual imported source and full map", async () => {
  const root = project("less-sibling");
  const app = join(root, "app");
  const shared = join(root, "app-shared");
  mkdirSync(app);
  mkdirSync(shared);
  const dependency = join(shared, "theme.less");
  writeFileSync(dependency, ".shared { width: 2px; }\n");
  const file = join(app, "entry.vue");
  const source = '@import "../app-shared/theme.less";\n';
  writeFileSync(file, "<style lang='less'>" + source + "</style>");
  const expected = await lessReference(file, source);
  writeJson(join(root, "independent-reference.json"), expected);
  const actual = produced(root, file, "less", source);
  identity(actual.outcome.provider, "less");
  const sources = wholeOutput(actual.outcome, file, expected);
  assert.deepEqual(sources, [
    { raw: dependency, resolved: pathToFileURL(dependency).href, entrypoint: false },
  ]);
  assert.equal(actual.out.length, 0);
  assert.equal(actual.err.length, 0);
});

await test("Less literal POSIX backslashes refuse changed leaf names and preserve unambiguous parent names", async (context) => {
  // Pinned Less source-map-output.normalizeFilename replaces every backslash
  // with '/'. A real POSIX filename must not acquire another file's identity.
  for (const location of ["entry", "parent", "collision"] as const) {
    const root = project("less-backslash-" + location);
    // ZIP upload normalizes backslashes. Keep these genuine POSIX paths
    // outside the artifact tree, retaining their exact bytes under ASCII names.
    const originalProject = mkdtempSync(join(tmpdir(), "vize-less-original-paths-"));
    context.after(() => rmSync(originalProject, { recursive: true, force: true }));
    symlinkSync(join(installation, "node_modules"), join(originalProject, "node_modules"), "dir");
    const folder = location === "parent" ? join(originalProject, "a\\b") : originalProject;
    mkdirSync(folder, { recursive: true });
    const file = join(folder, location === "parent" ? "entry.vue" : "a\\b.vue");
    if (location === "collision") {
      mkdirSync(join(originalProject, "a"));
      writeFileSync(join(originalProject, "a/b.vue"), ".dep { height: 3px; }\n");
    }
    const source =
      (location === "collision" ? '@import (less) "./a/b.vue";\n' : "") + ".a { width: 2px; }\n";
    writeFileSync(file, "<style lang='less'>" + source + "</style>");
    const files = location === "collision" ? [file, join(originalProject, "a/b.vue")] : [file];
    writeJson(
      join(root, "original-files.json"),
      files.map((path, index) => {
        const bytes = readFileSync(path);
        const retained = "original-file-" + index + ".bin";
        writeFileSync(join(root, retained), bytes);
        return { path, retained, bytes: bytes.length, sha256: sha(bytes) };
      }),
    );
    const expected = await lessReference(file, source);
    writeJson(join(root, "independent-reference.json"), expected);
    const actual = produced(root, file, "less", source);
    identity(actual.outcome.provider, "less");
    if (location !== "parent") {
      assert.deepEqual(actual.outcome.output, {
        css: expected.css,
        sourceMap: {
          raw: expected.map,
          association: { kind: "refused", issue: "SourceResolution" },
        },
        reportedDependencies: expected.imports,
      });
    } else {
      const sources = wholeOutput(actual.outcome, file, expected);
      assert.deepEqual(sources, [
        { raw: "entry.vue", resolved: pathToFileURL(file).href, entrypoint: true },
      ]);
    }
    assert.equal(actual.out.length, 0);
    assert.equal(actual.err.length, 0);
  }
});

await test("actual Less plugin nested native diagnostic fields produce a structured failure with full raw text and stack", async () => {
  const root = project("less-nested-error");
  writeFileSync(
    join(root, "plugin.cjs"),
    "module.exports={install:function(less){less.LessError.prototype.input={a:undefined,b:NaN};}};",
  );
  const file = join(root, "entry.vue");
  const source = '@plugin "./plugin.cjs";\n.a { width: @missing; }\n';
  writeFileSync(file, "<style lang='less'>" + source + "</style>");
  const less = object(require("less"), "actual Less module");
  const ctor: unknown = less.LessError;
  assert(typeof ctor === "function");
  const prototype = object(Reflect.get(ctor, "prototype"), "owning Less error prototype");
  const previous = Object.getOwnPropertyDescriptor(prototype, "input");
  let reference: Record<string, unknown> | undefined;
  let referenceText: string | undefined;
  try {
    await method(less, "render", [
      source,
      {
        filename: file,
        paths: [root],
        sourceMap: { outputSourceFiles: true, sourceMapBasepath: root + "/" },
      },
    ]);
  } catch (error: unknown) {
    referenceText = String(error);
    reference = object(error, "actual native Less error");
    writeJson(join(root, "independent-reference.json"), {
      text: referenceText,
      stack:
        reference.stack === undefined ? null : string(reference.stack, "complete native stack"),
      nativeInputInspection: inspect(reference.input, { depth: null, colors: false }),
      nativeInspection: inspect(error, {
        depth: null,
        colors: false,
        maxArrayLength: null,
        maxStringLength: null,
      }),
    });
  } finally {
    if (previous === undefined) Reflect.deleteProperty(prototype, "input");
    else Object.defineProperty(prototype, "input", previous);
  }
  assert(reference !== undefined, "the original undefined Less variable must fail");
  assert(referenceText !== undefined);
  const actual = produced(root, file, "less", source, provider, "failed");
  identity(actual.outcome.provider, "less");
  const diagnostic = keys(
    actual.outcome.error,
    ["text", "message", "name", "stack", "fields"],
    "entire native failed diagnostic",
  );
  assert.equal(diagnostic.text, referenceText);
  assert.equal(diagnostic.message, reference.message);
  assert.equal(diagnostic.name, reference.name);
  assert.equal(diagnostic.stack, reference.stack ?? null);
  const stack =
    diagnostic.stack === null ? null : string(diagnostic.stack, "unmodified complete child stack");
  const fields = object(diagnostic.fields, "all native diagnostic fields");
  assert.deepEqual(fields.input, {
    a: { $native: "undefined" },
    b: { $native: "non-finite", value: "NaN" },
  });
  assert.deepEqual(actual.out, Buffer.alloc(0));
  const text = string(diagnostic.text, "complete native text");
  assert.deepEqual(
    actual.err,
    Buffer.from(text + "\n" + (stack === null || stack === text ? "" : stack + "\n")),
  );
});
await test("Less logging plugins preserve complete CSS/maps and stdout independently, including the quiet control", async () => {
  for (const logging of [false, true]) {
    const root = project(logging ? "less-logging" : "less-quiet");
    const plugin =
      'module.exports={install:function(less,manager,functions){functions.add("logged",function(){' +
      (logging ? 'console.log("less plugin log");' : "") +
      'return new less.tree.Dimension(2,"px");});}};';
    writeFileSync(join(root, "plugin.cjs"), plugin);
    const file = join(root, "entry.vue");
    const source = '@plugin "./plugin.cjs";\n.a { width: logged(); }\n';
    writeFileSync(file, "<style lang='less'>" + source + "</style>");
    const expected = await lessReference(file, source);
    writeJson(join(root, "independent-reference.json"), expected);
    const actual = produced(root, file, "less", source);
    identity(actual.outcome.provider, "less");
    wholeOutput(actual.outcome, file, expected);
    assert.deepEqual(actual.out, Buffer.from(logging ? "less plugin log\n" : ""));
    assert.equal(actual.err.length, 0);
  }
});
await test("Stylus p() logs and quiet inputs retain the independently compiled full output and raw map", () => {
  for (const logging of [false, true]) {
    const root = project(logging ? "stylus-logging" : "stylus-quiet");
    const file = join(root, "entry.vue");
    const source = (logging ? 'p("provider log")\n' : "") + ".a\n  width 2px\n";
    writeFileSync(file, "<style lang='stylus'>" + source + "</style>");
    const stylus: unknown = require("stylus");
    assert(typeof stylus === "function");
    const initial: unknown = Reflect.apply(stylus, undefined, [source]);
    const configured = method(initial, "set", ["filename", file]);
    method(configured, "include", [root]);
    method(configured, "set", ["sourcemap", { inline: false, comment: false, basePath: root }]);
    const css = string(method(configured, "render", []), "independent CSS");
    assert(configured !== null && typeof configured === "object");
    const map = JSON.stringify(Reflect.get(configured, "sourcemap"));
    assert(map !== undefined);
    const expected = { css, map, imports: null };
    writeJson(join(root, "independent-reference.json"), expected);
    const actual = produced(root, file, "stylus", source);
    identity(actual.outcome.provider, "stylus");
    wholeOutput(actual.outcome, file, expected);
    assert.deepEqual(
      actual.out,
      Buffer.from(logging ? '\u001b[90minspect:\u001b[0m "provider log"\n' : ""),
    );
    assert.equal(actual.err.length, 0);
  }
});
