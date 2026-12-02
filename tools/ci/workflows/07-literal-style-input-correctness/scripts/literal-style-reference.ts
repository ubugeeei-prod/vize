import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fixtures, orderedRules } from "./literal-style-inputs.ts";
import { expectedCapture } from "./literal-style-expectations.ts";
import {
  array,
  boolean,
  call,
  decode,
  json,
  keys,
  object,
  parse,
  readJson,
  remainingWorkMs,
  run,
  sha,
  string,
  writeJson,
  type Json,
} from "./literal-style-io.ts";
import { nodeVersion, pins } from "./literal-style-pins.ts";

export function referenceRequire(directory: string): NodeJS.Require {
  return createRequire(join(directory, "package.json"));
}
export function parseRules(parser: unknown, css: string): Json {
  const root = object(call(parser, "parse", [css]), "CSS root");
  if (root.type !== "root") throw new Error("Reference CSS parser did not return a root");
  return json(
    array(root.nodes, "CSS root nodes").map((value) => {
      const rule = object(value, "CSS rule");
      if (rule.type !== "rule") throw new Error("Unexpected non-rule in complete CSS output");
      return {
        selector: string(rule.selector, "CSS selector"),
        declarations: array(rule.nodes, "CSS declarations").map((value) => {
          const declaration = object(value, "CSS declaration");
          if (declaration.type !== "decl")
            throw new Error("Unexpected non-declaration in complete CSS rule");
          return {
            property: string(declaration.prop, "CSS property"),
            value: string(declaration.value, "CSS value"),
            important:
              declaration.important === undefined
                ? false
                : boolean(declaration.important, "CSS important"),
          };
        }),
      };
    }),
  );
}
export async function archives(directory: string): Promise<Json> {
  mkdirSync(directory, { recursive: true });
  const results = [];
  for (const pin of pins) {
    const name = pin.name.replaceAll("/", "_").replaceAll("@", "");
    const path = join(directory, `${name}-${pin.version}.tgz`);
    const fd = openSync(path, "w");
    let status: number | null = null;
    let failure: string | null = null;
    writeJson(join(directory, `${name}-${pin.version}.http-started.json`), {
      url: pin.tarball,
      startedAt: Date.now(),
    });
    try {
      const response = await fetch(pin.tarball, {
        signal: AbortSignal.timeout(Math.min(120000, remainingWorkMs())),
      });
      status = response.status;
      if (response.body === null) throw new Error("Archive response has no body");
      const reader = response.body.getReader();
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        writeSync(fd, chunk.value);
      }
    } catch (error: unknown) {
      failure = error instanceof Error ? error.message : String(error);
    } finally {
      closeSync(fd);
    }
    const bytes = readFileSync(path);
    writeJson(join(directory, `${name}-${pin.version}.http.json`), {
      status,
      bytes: bytes.length,
      sha256: sha(bytes),
      failure,
    });
    if (failure !== null || status !== 200)
      throw new Error(`Archive HTTP failure for ${pin.name}; inspect raw partial body/status`);
    const integrity = "sha512-" + createHash("sha512").update(bytes).digest("base64");
    assert.equal(integrity, pin.integrity, `${pin.name} archive integrity`);
    results.push({ ...pin, sha256: sha(bytes), bytes: bytes.length });
  }
  return json(results);
}
export function verifyInstallation(directory: string): NodeJS.Require {
  const require = referenceRequire(directory);
  const lock = object(readJson(join(directory, "package-lock.json")), "reference package lock");
  const packages = object(lock.packages, "reference locked packages");
  for (const pin of pins) {
    const installed = object(
      readJson(join(directory, "node_modules", pin.name, "package.json")),
      pin.name,
    );
    assert.equal(installed.version, pin.version, `${pin.name} installed version`);
    const locked = object(packages[`node_modules/${pin.name}`], `${pin.name} locked package`);
    assert.equal(locked.version, pin.version, `${pin.name} locked version`);
    assert.equal(locked.resolved, pin.tarball, `${pin.name} locked archive`);
    assert.equal(locked.integrity, pin.integrity, `${pin.name} locked integrity`);
  }
  for (const [name, value] of Object.entries(packages)) {
    if (name === "") continue;
    const entry = object(value, `locked dependency ${name}`);
    string(entry.version, `${name} version`);
    const resolved = string(entry.resolved, `${name} resolved`);
    const integrity = string(entry.integrity, `${name} integrity`);
    if (!resolved.startsWith("https://registry.npmjs.org/") || !integrity.startsWith("sha512-"))
      throw new Error(`Unpinned dependency ${name}`);
  }
  return require;
}
async function provider(id: string, directory: string): Promise<Json> {
  const input = fixtures.find((row) => row.id === id && row.refusal === null);
  if (input === undefined) throw new Error(`Unknown positive fixture ${id}`);
  const require = verifyInstallation(directory);
  const language = input.language.toLowerCase();
  const dialect = language === "styl" ? "stylus" : language;
  const warnings: Json[] = [];
  let css: string;
  const body = "\r\n" + input.body;
  if (dialect === "scss" || dialect === "sass") {
    const api: unknown = require("sass");
    const result = object(
      call(api, "compileString", [
        body,
        {
          syntax: dialect === "sass" ? "indented" : "scss",
          style: "expanded",
          logger: {
            warn(message: unknown) {
              warnings.push(json(message));
            },
            debug(message: unknown) {
              warnings.push(json(message));
            },
          },
        },
      ]),
      "Sass result",
    );
    css = string(result.css, "Sass CSS");
  } else if (dialect === "less") {
    const api: unknown = require("less");
    const logger: unknown = Reflect.get(object(api, "Less API"), "logger");
    call(logger, "addListener", [
      {
        warn(message: unknown) {
          warnings.push(json(message));
        },
        error(message: unknown) {
          warnings.push(json(message));
        },
      },
    ]);
    const result = object(
      await call(api, "render", [body, { filename: "Original.less" }]),
      "Less result",
    );
    assert.deepEqual(array(result.imports, "Less imports"), []);
    css = string(result.css, "Less CSS");
  } else if (dialect === "stylus") {
    const api: unknown = require("stylus");
    css = await new Promise<string>((resolveCss, reject) => {
      call(api, "render", [
        body,
        { filename: "Original.styl", compress: false },
        (error: unknown, output: unknown) => {
          if (error !== null && error !== undefined) reject(new Error(String(error)));
          else {
            try {
              resolveCss(string(output, "Stylus CSS"));
            } catch (error) {
              reject(error);
            }
          }
        },
      ]);
    });
  } else throw new Error(`Unknown dialect ${dialect}`);
  assert.deepEqual(warnings, [], `${id} complete warnings`);
  const parser: unknown = require("postcss");
  const rules = parseRules(parser, css);
  assert.deepEqual(rules, orderedRules, `${id} full provider rule/declaration contract`);
  return json({
    id,
    dialect,
    source: input.source,
    block: body,
    sourceSha256: sha(input.source),
    blockSha256: sha(body),
    css,
    cssSha256: sha(css),
    rules,
    warnings,
    errors: [],
    nodeVersion: process.version,
  });
}
export function referenceRows(directory: string, custody: string): Json[] {
  return fixtures
    .filter((input) => input.refusal === null)
    .map((input, index) => {
      const label = `${String(index).padStart(2, "0")}-${input.id}`;
      const bytes = run(
        process.execPath,
        [fileURLToPath(import.meta.url), "provider", directory, input.id],
        directory,
        custody,
        label,
      );
      assert.equal(
        readFileSync(join(custody, `${label}.stderr.bin`)).length,
        0,
        `${input.id} complete provider stderr`,
      );
      const result = keys(
        parse(bytes),
        [
          "id",
          "dialect",
          "source",
          "block",
          "sourceSha256",
          "blockSha256",
          "css",
          "cssSha256",
          "rules",
          "warnings",
          "errors",
          "nodeVersion",
        ],
        input.id,
      );
      for (const field of [
        "id",
        "dialect",
        "source",
        "block",
        "sourceSha256",
        "blockSha256",
        "css",
        "cssSha256",
        "nodeVersion",
      ])
        string(result[field], `${input.id} ${field}`);
      array(result.rules, `${input.id} rules`);
      assert.deepEqual(array(result.warnings, `${input.id} warnings`), []);
      assert.deepEqual(array(result.errors, `${input.id} errors`), []);
      assert.equal(result.id, input.id);
      assert.equal(result.nodeVersion, nodeVersion);
      return json(result);
    });
}
export function install(directory: string, custody: string): void {
  assert.equal(process.version, nodeVersion, "actual owner Node");
  run(
    join(dirname(process.execPath), "npm"),
    ["ci", "--ignore-scripts", "--omit=optional", "--no-audit", "--no-fund"],
    directory,
    custody,
    "npm-ci",
  );
  verifyInstallation(directory);
}
async function main(): Promise<void> {
  assert.equal(process.version, nodeVersion, "actual owner Node");
  const [mode, directoryArg, destinationArg] = process.argv.slice(2);
  if (directoryArg === undefined || destinationArg === undefined)
    throw new Error("Expected mode, reference directory and output/id");
  const directory = resolve(directoryArg);
  if (mode === "provider") {
    process.stdout.write(JSON.stringify(await provider(destinationArg, directory)) + "\n");
    return;
  }
  if (mode !== "freeze") throw new Error("Unknown reference mode");
  const destination = resolve(destinationArg);
  const custody = join(directory, "custody");
  mkdirSync(directory, { recursive: true });
  const packageJson = {
    name: "vize-literal-style-references",
    private: true,
    version: "1.0.0",
    engines: { node: "24.14.0" },
    dependencies: Object.fromEntries(pins.map((pin) => [pin.name, pin.version])),
  };
  writeJson(join(directory, "package.json"), packageJson);
  if (!existsSync(join(directory, "package-lock.json")))
    run(
      join(dirname(process.execPath), "npm"),
      ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"],
      directory,
      custody,
      "npm-lock",
    );
  const archiveProof = await archives(join(directory, "archives"));
  install(directory, custody);
  const require = verifyInstallation(directory);
  const codec: unknown = require("@jridgewell/sourcemap-codec");
  const rows = referenceRows(directory, custody);
  assert.equal(rows.length, 9);
  assert.equal(fixtures.length, 46);
  const capture = expectedCapture(codec);
  mkdirSync(destination, { recursive: true });
  for (const name of ["package.json", "package-lock.json"])
    writeFileSync(join(destination, name), readFileSync(join(directory, name)));
  writeJson(
    join(destination, "inputs.json"),
    json(
      fixtures.map((input) => ({ id: input.id, language: input.language, source: input.source })),
    ),
  );
  writeJson(join(destination, "bundle.json"), {
    schema: "vize-literal-style-reference-bundle-v1",
    nodeVersion: process.version,
    pins: json(pins),
    packageLockSha256: sha(readFileSync(join(directory, "package-lock.json"))),
    archiveProof,
    referenceRows: rows,
    expectedCapture: capture,
  });
  writeFileSync(
    join(destination, "bundle.sha256"),
    sha(readFileSync(join(destination, "bundle.json"))) + "\n",
  );
  process.stdout.write(
    `frozen independent provider rows=${rows.length} native contract rows=${fixtures.length} bundle=${sha(readFileSync(join(destination, "bundle.json")))}\n`,
  );
}
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main();
