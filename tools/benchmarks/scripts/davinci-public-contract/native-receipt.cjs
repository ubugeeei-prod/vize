const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const native = require("@vizejs/native");

const root = fs.realpathSync(process.cwd());
const modules = path.join(root, "node_modules");
assert.equal(typeof native.compileTsrx, "function");
assert.equal(typeof native.runCli, "function");
const images = Object.keys(require.cache).filter((file) => file.endsWith(".node")).map((file) => {
  const real = fs.realpathSync(file);
  assert(real.startsWith(modules + path.sep), "native image escaped the fresh public install");
  const bytes = fs.readFileSync(real);
  return { path: path.relative(root, real), bytes: bytes.length,
    sha256: crypto.createHash("sha256").update(bytes).digest("hex") };
});
assert.equal(images.length, 1, "one native Vize addon must be loaded");
const rules = native.getPatinaRules();
assert(Array.isArray(rules) && rules.length > 0);
assert(new Set(rules.map((rule) => rule.name)).size === rules.length);
const source = "export function Alpha() @{ <p /> }";
const plain = native.compileTsrx(source, {
  filename: "/public/Alpha.tsrx", target: "dom", eraseTypes: false, sourceMap: false,
});
const mapped = native.compileTsrx(source, {
  filename: "/public/Alpha.tsrx", target: "dom", eraseTypes: false, sourceMap: true,
});
assert.deepEqual(plain.errors, []);
assert.deepEqual(mapped.errors, []);
assert.equal(mapped.code, plain.code);
assert.equal(typeof mapped.map, "string");
const refusals = [];
for (const [target, eraseTypes, expected] of [
  ["dom", true, ["source maps of TSRX modules are not supported yet"]],
  ["ssr", false, ["Ssr emission of TSRX modules is not supported yet", "source maps of TSRX modules are not supported yet"]],
  ["vapor", false, ["Vapor emission of TSRX modules is not supported yet", "source maps of TSRX modules are not supported yet"]],
]) {
  const result = native.compileTsrx(source, {
    filename: "/public/Alpha.tsrx", target, eraseTypes, sourceMap: true,
  });
  assert(result.code === undefined || result.code === null);
  assert(result.map === undefined || result.map === null);
  assert.deepEqual(result.errors.map((error) => error.message), expected);
  assert(result.errors.every((error) => error.code === "unsupported" && error.start === 0
    && error.end === Buffer.byteLength(source) && error.line === 1 && error.column === 0));
  refusals.push({ target, eraseTypes, result });
}
fs.writeFileSync(process.argv[2], JSON.stringify({
  schema: "vize.davinci-public-contract.native", version: 1,
  images, buildToken: native.getNativeBuildToken(), rules: rules.map((rule) => rule.name),
  rawDom: { plain, mapped },
  compileTsrx: require.resolve("@vizejs/native"), refusals,
}, null, 2) + "\n");
