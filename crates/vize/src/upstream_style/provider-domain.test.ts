import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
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
function produced(folder: string, file: string, lang: string, source: string, entry = provider) {
  const request = { file, lang, source };
  const input = join(folder, "request.json");
  const response = join(folder, "response.bin");
  const stdout = join(folder, "stdout.bin");
  const stderr = join(folder, "stderr.bin");
  writeJson(input, request);
  const fds = [openSync(input, "r"), openSync(stdout, "w"), openSync(stderr, "w")];
  writeJson(join(folder, "started.json"), {
    command: process.execPath,
    args: [entry],
    entrySha256: sha(readFileSync(entry)),
    timeoutMs: 10000,
    request,
    response,
  });
  let status: ReturnType<typeof spawnSync>;
  try {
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
  const outcome = keys(packet.outcome, ["kind", "provider", "output"], "complete compiled outcome");
  assert.equal(outcome.kind, "compiled");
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
