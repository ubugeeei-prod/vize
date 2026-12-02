import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { componentRawPropExports } from "../../npm/cli/scripts/component-raw-prop-exports.ts";

const repository = fileURLToPath(new URL("../../", import.meta.url));
const fixtures = path.join(
  repository,
  "tests/_fixtures/differential/typechecker/library-generic-props-fallback-13021",
);
const request = createRequire(path.join(repository, "tests/package.json"));
const vueTscManifest = request.resolve("vue-tsc/package.json");
const oracleRequest = createRequire(vueTscManifest);
const ts = oracleRequest("typescript") as typeof import("typescript");
const vue = fs.realpathSync(path.dirname(request.resolve("vue/package.json")));
assert.equal(JSON.parse(fs.readFileSync(vueTscManifest, "utf8")).version, "3.3.14");
assert.equal(ts.version, "6.0.3");
assert.equal(request("vue/package.json").version, "3.6.0-beta.10");

function workspace() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-functional-prop-contract-"));
  fs.mkdirSync(path.join(directory, "node_modules"));
  fs.symlinkSync(
    vue,
    path.join(directory, "node_modules/vue"),
    process.platform === "win32" ? "junction" : "dir",
  );
  return directory;
}

await test("the actual shared helper preserves strict, loose and constructor-first generic contracts", (t) => {
  const directory = workspace();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const probe = path.join(directory, "probe.ts");
  const shared = path.join(directory, "shared.d.ts");
  fs.copyFileSync(path.join(fixtures, "constructor-priority/helper-probe.ts.txt"), probe);
  // IsAny is defined by the surrounding production preamble. Every component
  // helper below is the actual owning declaration, with no copied predicate.
  fs.writeFileSync(
    shared,
    'declare module "vize:virtual-ts" { type $IsAny<T> = 0 extends (1 & T) ? true : false; }\n' +
      fs.readFileSync(
        path.join(
          repository,
          "crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
        ),
        "utf8",
      ),
  );
  const program = ts.createProgram([probe, shared], {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  });
  const diagnostics = ts.getPreEmitDiagnostics(program).map((diagnostic) => {
    assert.equal(diagnostic.file?.fileName, probe);
    assert.notEqual(diagnostic.start, undefined);
    const position = diagnostic.file!.getLineAndCharacterOfPosition(diagnostic.start!);
    return {
      line: position.line + 1,
      column: position.character + 1,
      code: diagnostic.code,
      message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
    };
  });
  assert.deepEqual(
    diagnostics.map((d) => [d.line, d.code]),
    [
      [11, 2353],
      [12, 2353],
      [13, 2339],
      [14, 2339],
      [15, 2345],
      [16, 2322],
      [22, 2322],
      [31, 2322],
    ],
  );
  assert.equal(diagnostics[2].message, "Property 'noSuchMember' does not exist on type 'number'.");
  assert.equal(diagnostics[3].message, diagnostics[2].message);
  assert.equal(diagnostics[6].message, "Type 'number' is not assignable to type 'string'.");
  for (const extension of ["ts", "mts", "cts"]) {
    const file = path.join(repository, `npm/cli/virtual-ts.d.${extension}`);
    const sdkProbe = path.join(directory, `sdk-${extension}.ts`);
    fs.writeFileSync(
      sdkProbe,
      fs.readFileSync(probe, "utf8").replace('"vize:virtual-ts"', JSON.stringify(file)),
    );
    const sdk = ts.createProgram([sdkProbe], program.getCompilerOptions());
    assert.deepEqual(
      ts.getPreEmitDiagnostics(sdk).map((d) => {
        const position = d.file!.getLineAndCharacterOfPosition(d.start!);
        return {
          line: position.line + 1,
          column: position.character + 1,
          code: d.code,
          message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
        };
      }),
      diagnostics,
      `the shipped ${extension} helper retains the complete semantic packet`,
    );
  }
});

await test("pinned vue-tsc gives the constructor priority over a generic VNode call signature", (t) => {
  const directory = workspace();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.mkdirSync(path.join(directory, "src"));
  for (const file of ["src/libs.ts", "src/App.vue"])
    fs.copyFileSync(
      path.join(fixtures, "constructor-priority", file + ".txt"),
      path.join(directory, file),
    );
  fs.copyFileSync(
    path.join(fixtures, "reported/tsconfig.strict.json.txt"),
    path.join(directory, "tsconfig.json"),
  );
  const result = spawnSync(
    process.execPath,
    [
      path.join(path.dirname(vueTscManifest), "bin/vue-tsc.js"),
      "--project",
      "tsconfig.json",
      "--noEmit",
      "--pretty",
      "false",
    ],
    { cwd: directory, encoding: "utf8", timeout: 120_000 },
  );
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 2);
  assert.equal(result.stderr, "");
  assert.equal(
    result.stdout,
    fs.readFileSync(path.join(fixtures, "constructor-priority/vue-tsc-3.3.14.txt"), "utf8"),
  );
});

await test("SDK generation refuses an unrecognized prop checker", async () => {
  const file = "npm/cli/virtual-ts.d.ts";
  const original = fs.readFileSync(path.join(repository, file), "utf8");
  const source = ts.createSourceFile(file, original, ts.ScriptTarget.Latest, true);
  const aliases = source.statements.filter(
    (node): node is import("typescript").TypeAliasDeclaration =>
      ts.isTypeAliasDeclaration(node) && node.name.text === "$PropChecker",
  );
  assert.equal(aliases.length, 1);
  const alias = aliases[0]!;
  const foreign =
    original.slice(0, alias.getStart(source)) +
    "export type $PropChecker<C, P, T> = never;" +
    original.slice(alias.end);
  await assert.rejects(
    componentRawPropExports(repository, new Map([[file, foreign]])),
    /unknown prop checker; refuse to overwrite drift/,
  );
});
