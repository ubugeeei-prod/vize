// Static syntax authority only. This module never evaluates either compared program.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire, stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";

const TYPED_SHA = "2017eafd244ccdea32dbcb0450e1e0aa369d3bf623fc06c59d47569a9fbb5793";
const REFERENCE_SHA = "b3dba9f6dfa33c89308c57360b953a2e70e0f56cb712ab101ae5b804049e17d5";
const PARSER_VERSION = "7.29.17";
const sha = (value) => crypto.createHash("sha256").update(value).digest("hex");

function owned(provider, file) {
  const root = fs.realpathSync(provider);
  const resolved = fs.realpathSync(file);
  const relative = path.relative(root, resolved);
  assert.ok(relative && !relative.startsWith("..") && !path.isAbsolute(relative));
  assert.ok(fs.statSync(resolved).isFile());
  return { path: resolved, sha256: sha(fs.readFileSync(resolved)) };
}

export function loadParser(provider) {
  const require = createRequire(path.join(provider, "package.json"));
  const executable = owned(provider, require.resolve("@babel/parser"));
  const manifest = owned(provider, require.resolve("@babel/parser/package.json"));
  assert.equal(JSON.parse(fs.readFileSync(manifest.path, "utf8")).version, PARSER_VERSION);
  assert.equal(
    executable.sha256,
    "1ac9a921e7e94981dd8e1d15d3cda2b9cf7e42328d1ea8b784d9ee3d2f5626b5",
  );
  assert.equal(manifest.sha256, "7af8de231d63e3b7a43153a48b3d4c0338fea52384004b16856cbcb339cd1d3e");
  return {
    parse: require("@babel/parser").parse,
    receipt: { version: PARSER_VERSION, executable, manifest },
  };
}

// The removed fields are source positions and comment bookkeeping only. Every
// other AST field and every executable token's exact spelling remain compared.
const TRIVIA = new Set([
  "start",
  "end",
  "loc",
  "range",
  "comments",
  "leadingComments",
  "trailingComments",
  "innerComments",
  "tokens",
]);
function syntax(value, parent = "") {
  if (Array.isArray(value)) return value.map((item) => syntax(item));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !TRIVIA.has(key) && !(parent === "extra" && key === "parenStart"))
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      // Babel stores the trailing comma's absolute source offset here. Keep
      // its presence, while executable tokens retain the exact comma itself.
      .map(([key, item]) => {
        if (parent === "extra" && key === "trailingComma") {
          assert.ok(Number.isInteger(item) && item >= 0);
          return [key, true];
        }
        return [key, syntax(item, key)];
      }),
  );
}

function program(source, parse) {
  const ast = parse(source, {
    sourceType: "module",
    tokens: true,
    createParenthesizedExpressions: true,
  });
  assert.deepEqual(ast.errors, []);
  const tokens = ast.tokens
    .filter((token) => typeof token.type !== "string" && token.type.label !== "eof")
    .map((token) => [token.type.label, source.slice(token.start, token.end)]);
  return { tokens, ast: syntax(ast) };
}

export function comparePrograms(erased, reference, parse) {
  const actual = program(erased, parse);
  const expected = program(reference, parse);
  assert.deepEqual(actual.tokens, expected.tokens, "type erasure changed executable tokens");
  assert.deepEqual(actual.ast, expected.ast, "type erasure changed JavaScript syntax/ASI");
  assert.ok(actual.tokens.length > 0);
  return {
    executableTokens: actual.tokens.length,
    tokenSha256: sha(JSON.stringify(actual.tokens)),
    astSha256: sha(JSON.stringify(actual.ast)),
  };
}

export function requireNode(version) {
  assert.equal(version, "v24.14.0", "the actual erasure producer must be Node24.14.0");
}

export function controls(provider) {
  const { parse, receipt } = loadParser(provider);
  const reference = "export default function f(){return 1;}\n";
  assert.ok(comparePrograms(reference, reference, parse).executableTokens);
  comparePrograms("/*trivia*/ export default function f() { return 1; }\n", reference, parse);
  comparePrograms("/*offset shift*/ const x = { value: 1, };", "const x={value:1,};", parse);
  const mutations = [
    ["export default function f(){return 2;}", reference],
    [
      "export default function f(){return value.other;}",
      "export default function f(){return value.member;}",
    ],
    ["export default function f(){return;}", reference],
    ["export default function f(){return\n1;}", reference],
    ["export default function f(){return/*\n*/1;}", reference],
    ["assert.equal(value,2);", "assert.equal(value,1);"],
    ["assert.equal(value,1);", "assert.equal(value,1);assert.equal(other,2);"],
    ["second();first();", "first();second();"],
    ["assert.ok(input,'different');", "assert.ok(input,'fixed');"],
    ["const x=await f();", "const x=(await f());"],
    ["const x:number=1;", "const x=1;"],
    ["export default (", reference],
    ["const x={value:1};", "const x={value:1,};"],
  ];
  for (const [actual, expected] of mutations)
    assert.throws(() => comparePrograms(actual, expected, parse));
  for (const version of ["v25.8.1", "v24.14.1", "24.14.0"])
    assert.throws(() => requireNode(version));
  requireNode("v24.14.0");
  return {
    scope: "pure static syntax controls; neither program evaluated",
    parser: receipt,
    positive: 3,
    refusals: mutations.length + 3,
  };
}

function main() {
  const [typedPath, referencePath, provider] = process.argv.slice(2);
  assert.ok(typedPath && referencePath && provider);
  requireNode(process.version);
  const typed = fs.readFileSync(typedPath, "utf8");
  const reference = fs.readFileSync(referencePath, "utf8");
  assert.equal(sha(typed), TYPED_SHA, "foreign typed fixture");
  assert.equal(sha(reference), REFERENCE_SHA, "foreign original-host reference");
  const { parse, receipt } = loadParser(provider);
  const control = controls(provider);
  const erased = stripTypeScriptTypes(typed, { mode: "strip" });
  const proof = comparePrograms(erased, reference, parse);
  assert.equal(proof.executableTokens, 1078);
  process.stdout.write(
    JSON.stringify({
      schema: "vize.options-runtime-erasure.v1",
      nodeVersion: process.version,
      nodeExecutable: fs.realpathSync(process.execPath),
      nodeExecutableSha256: sha(fs.readFileSync(process.execPath)),
      typedSha256: sha(typed),
      referenceSha256: sha(reference),
      erasedSha256: sha(erased),
      erased,
      proof,
      parser: receipt,
      controls: control,
    }) + "\n",
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
