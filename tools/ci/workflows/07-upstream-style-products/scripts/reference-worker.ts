// Direct official APIs, independently called; no producer imports or evaluation.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { array, call, json, object, parse, string, type Json } from "./literal-style-io.ts";
import { cases } from "./inputs.ts";
import { read, referenceError } from "./reference-native.ts";
async function main(): Promise<void> {
  const [inputFile, installation, project, id] = process.argv.slice(2);
  assert(
    inputFile !== undefined &&
      installation !== undefined &&
      project !== undefined &&
      id !== undefined,
  );
  const row = cases(parse(readFileSync(inputFile))).find((row) => row.id === id);
  assert(row !== undefined);
  const directory = join(project, id);
  const file = join(directory, row.fileName);
  assert.deepEqual(readFileSync(file), Buffer.from(row.source));
  for (const [name, source] of Object.entries(row.dependencies))
    assert.deepEqual(readFileSync(join(directory, name)), Buffer.from(source));
  const require = createRequire(join(installation, "package.json"));
  const name = row.language === "scss" || row.language === "sass" ? "sass" : row.language;
  const tool: unknown = require(name);
  const version = read(tool, "info") ?? read(tool, "version");
  const provider = {
    package: name,
    resolvedEntry: require.resolve(name),
    reportedVersion: version === undefined ? null : json(version),
  };
  let result: unknown;
  let renderer: unknown;
  try {
    if (name === "sass")
      result = call(tool, "compileString", [
        row.body,
        {
          syntax: row.language === "sass" ? "indented" : "scss",
          url: pathToFileURL(file),
          loadPaths: [directory],
          sourceMap: true,
          sourceMapIncludeSources: true,
        },
      ]);
    else if (name === "less")
      result = await call(tool, "render", [
        row.body,
        {
          filename: file,
          paths: [directory],
          sourceMap: { outputSourceFiles: true, sourceMapBasepath: directory },
        },
      ]);
    else {
      assert(typeof tool === "function");
      const created: unknown = Reflect.apply(tool, undefined, [row.body]);
      renderer = call(created, "set", ["filename", file]);
      renderer = call(renderer, "include", [directory]);
      renderer = call(renderer, "set", [
        "sourcemap",
        { inline: false, comment: false, basePath: directory },
      ]);
      result = call(renderer, "render", []);
    }
  } catch (error: unknown) {
    process.stdout.write(
      JSON.stringify({
        provider,
        row: {
          kind: "error",
          caseId: id,
          file,
          language: row.language,
          body: row.body,
          error: referenceError(error),
        },
      }),
    );
    return;
  }
  let css: string;
  let map: unknown;
  let dependencies: Json;
  if (name === "sass") {
    const output = object(result, "actual Sass output");
    css = string(output.css, "whole CSS");
    map = output.sourceMap;
    dependencies = array(output.loadedUrls, "actual URLs").map((url) => {
      assert(url instanceof URL);
      return url.href;
    });
  } else if (name === "less") {
    const output = object(result, "actual Less output");
    css = string(output.css, "whole CSS");
    map = output.map;
    dependencies = array(output.imports, "actual imports").map((value) =>
      string(value, "actual import"),
    );
  } else {
    css = string(result, "whole CSS");
    map = read(renderer, "sourcemap");
    dependencies = null;
  }
  const rawMap =
    map === undefined || map === null ? null : typeof map === "string" ? map : JSON.stringify(map);
  assert(rawMap !== undefined);
  const parsedMap = rawMap === null ? null : parse(Buffer.from(rawMap));
  process.stdout.write(
    JSON.stringify({
      provider,
      row: {
        kind: "compiled",
        caseId: id,
        file,
        language: row.language,
        body: row.body,
        css,
        rawMap,
        parsedMap: json(parsedMap),
        reportedDependencies: dependencies,
      },
    }),
  );
}
if (import.meta.main) await main();
