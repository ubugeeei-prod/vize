"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const ts = require("../node_modules/typescript");
const {
  resolveVueImportDefinition,
} = require("../../typechecker/adapters/typescript-plugin/import-resolution.cjs");

for (const newline of ["\n", "\r\n"]) {
  void test("component re-exports retain linked package paths " + JSON.stringify(newline), () => {
    const main = "/project/main.mts";
    const source = ['import { Card } from "aliased";', "Card;"].join(newline);
    const files = {
      [main]: source,
      "/store/aliased/index.mts": 'export { default as Card } from "./Card.vue";',
      "/store/aliased/Card.vue": "declare const Card: {}; export default Card;",
    };
    const resolve = (name, containingFile) => {
      const requested =
        name === "aliased"
          ? "/project/node_modules/aliased/index.mts"
          : path.posix.resolve(path.posix.dirname(containingFile), name);
      const physical = requested.replace("/project/node_modules/aliased/", "/store/aliased/");
      return Object.hasOwn(files, physical)
        ? {
            resolvedFileName: physical,
            ...(physical !== requested ? { originalPath: requested } : {}),
            extension: physical.endsWith(".mts") ? ts.Extension.Mts : ts.Extension.Ts,
          }
        : undefined;
    };
    const host = {
      getCompilationSettings: () => ({
        noLib: true,
        allowNonTsExtensions: true,
        module: ts.ModuleKind.NodeNext,
        moduleResolution: ts.ModuleResolutionKind.NodeNext,
      }),
      getCurrentDirectory: () => "/project",
      getDefaultLibFileName: () => "/lib.d.ts",
      getScriptFileNames: () => [main],
      getScriptVersion: () => "1",
      getScriptKind: () => ts.ScriptKind.TS,
      getScriptSnapshot: (file) =>
        Object.hasOwn(files, file) ? ts.ScriptSnapshot.fromString(files[file]) : undefined,
      fileExists: (file) => Object.hasOwn(files, file),
      readFile: (file) => files[file],
      resolveModuleNames: (names, containingFile) =>
        names.map((name) => resolve(name, containingFile)),
    };
    const service = ts.createLanguageService(host);
    try {
      const support = { virtual: { get: () => undefined, resolve } };
      for (const marker of ["aliased", "Card;"]) {
        const result = resolveVueImportDefinition(
          ts,
          support,
          main,
          source.lastIndexOf(marker) + 1,
          service,
        );
        assert.equal(result?.definition.fileName, "/project/node_modules/aliased/Card.vue");
      }
    } finally {
      service.dispose();
    }
  });
}
