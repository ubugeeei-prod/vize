/** Independent compiler references; package integrity is pinned to the repo lock. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

function record(value: unknown): asserts value is Record<string, unknown> {
  assert(typeof value === "object" && value !== null && !Array.isArray(value));
}

const oracle = process.env.VIZE_ENTITY_ORACLE_DIR ?? path.dirname(fileURLToPath(import.meta.url));
const requireOracle = createRequire(path.join(oracle, "package.json"));
function packageRecord(name: string): Record<string, unknown> {
  const value: unknown = requireOracle(name);
  record(value);
  return value;
}
function compile(name: string, source: string, options: Record<string, unknown>): string {
  const compiler = packageRecord(name);
  assert.equal(typeof compiler.compile, "function");
  const result: unknown = Reflect.apply(compiler.compile as (...args: unknown[]) => unknown, compiler, [source, options]);
  record(result);
  assert.equal(typeof result.code, "string");
  return result.code as string;
}
function attributeValues(source: string): { name: string; start: number; end: number; escaped: string }[] {
  const compiler = packageRecord("@vue/compiler-dom");
  assert.equal(typeof compiler.parse, "function");
  const ast: unknown = Reflect.apply(compiler.parse as (...args: unknown[]) => unknown, compiler, [source]);
  const result: { name: string; start: number; end: number; escaped: string }[] = [];
  function visit(node: unknown): void {
    record(node);
    if (Array.isArray(node.props)) {
      for (const prop of node.props as unknown[]) {
        record(prop);
        if (prop.type !== 6 || prop.value === undefined) continue;
        record(prop.value);
        assert.equal(typeof prop.name, "string");
        assert.equal(typeof prop.value.content, "string");
        record(prop.value.loc);
        record(prop.value.loc.start);
        record(prop.value.loc.end);
        const begin = prop.value.loc.start.offset;
        const end = prop.value.loc.end.offset;
        assert(typeof begin === "number" && typeof end === "number");
        const quoted = source.slice(begin, end);
        assert((quoted.startsWith('"') && quoted.endsWith('"')) || (quoted.startsWith("'") && quoted.endsWith("'")));
        result.push({
          name: prop.name as string,
          start: Buffer.byteLength(source.slice(0, begin + 1)),
          end: Buffer.byteLength(source.slice(0, end - 1)),
          escaped: JSON.stringify(prop.value.content).slice(1, -1),
        });
      }
    }
    if (Array.isArray(node.children)) for (const child of node.children as unknown[]) {
      if (typeof child === "object" && child !== null) visit(child);
    }
  }
  visit(ast);
  return result;
}
const domPackage = packageRecord("@vue/compiler-dom/package.json");
const ssrPackage = packageRecord("@vue/compiler-ssr/package.json");
assert.equal(domPackage.version, "3.5.35");
assert.equal(ssrPackage.version, "3.5.35");
const lock: unknown = JSON.parse(readFileSync(path.join(oracle, "package-lock.json"), "utf8"));
record(lock);
record(lock.packages);
const packages = lock.packages;
function locked(name: string): string {
  const match = Object.entries(packages).find(([key]) => key.endsWith(`node_modules/${name}`));
  assert(match, `missing lock entry for ${name}`);
  record(match[1]);
  assert.equal(typeof match[1].integrity, "string");
  return match[1].integrity as string;
}
const domIntegrity = locked("@vue/compiler-dom");
const ssrIntegrity = locked("@vue/compiler-ssr");
assert.equal(domIntegrity, "sha512-k+bprkXxuqhVajgTx5mUHuir7TwQzUKOWR40ng1ncAqQRPnrLngGGgqVEEhOnTMlc8btHYVKmrP8s5Qyg0hvYA==");
assert.equal(ssrIntegrity, "sha512-rGhAeXgdM7/ffTJGXT69rCCdTmjDewnFuUZfBQQHTdcEBeWdT5HCGY60y2ytLJr9/Dsu7IntUi5z/w0h6Rjnzw==");
const options = {
  mode: "module", prefixIdentifiers: true, hoistStatic: false, comments: true,
  filename: "CompleteEntities.vue",
};
const cases: readonly (readonly [string, string])[] = [
  ["text", "<p>&fjlig; &NotEqualTilde; &acE; &nparsl;</p>"],
  ["attributes", '<div title="&fjlig; &NotEqualTilde;" class="&fjlig; fj"></div>'],
  ["v-pre", '<div v-pre title="&fjlig;">&fjlig; &NotEqualTilde;</div>'],
  ["table", '<table><div title="&fjlig;">&NotEqualTilde;</div><tr><td>&fjlig;</td></tr></table>'],
  ["context", '<p title="&amp=1 &timesX &#128; &unknown;">&amp=1 &timesX &#128; &unknown;</p>'],
  ["raw-class", '<div class="&amp=1 &timesX" :class="kind"></div>'],
  ["raw-key", '<ul><li v-for="item in items" key="&amp=1 &timesX">{{ item }}</li></ul>'],
  ["raw-outlet", '<slot name="&amp=1 &timesX" title="&amp=1 &timesX">fallback</slot>'],
  ["parsed-nested", '<p :title="\'&amp;amp; &amp;timesX &timesX &fjlig;\'">&amp;amp; &amp;timesX &timesX</p>'],
  ["carrier-key", '<template v-if="ok" key="&amp=1 &timesX"><p>x</p><p>y</p></template>'],
  ["parsed-padding", '<!-- 雪😀 -->\r\n<p :title="\r\n  \'&amp;amp; &amp;timesX &timesX &fjlig;\' \r\n">雪😀 &fjlig;</p>'],
  ["raw-style", '<p style="--&fjlig;:1;--x:&amp=1;--y:&timesX;--z:&fjlig;" :style="style"></p>'],
  ["attribute-parens", '<p title="&amp;#40;&amp;#040;&amp;#41;&amp;#041;">parentheses</p>'],
];
const hash = (value: string): string => createHash("sha256").update(value).digest("hex");
const fixtures = cases.flatMap(([name, source]) => [false, true].map((hoistStatic) => {
  const id = name + (hoistStatic ? "-hoisted" : "");
  const effectiveOptions = { ...options, hoistStatic };
  const warnings: { code: number | undefined; message: string }[] = [];
  const code = compile("@vue/compiler-dom", source, {
    ...effectiveOptions,
    onWarn(warning: unknown) {
      record(warning);
      assert.equal(typeof warning.message, "string");
      warnings.push({
        code: typeof warning.code === "number" ? warning.code : undefined,
        message: warning.message as string,
      });
    },
  });
  const ssrCode = compile("@vue/compiler-ssr", source, effectiveOptions);
  const ssrCodeWithoutComments = compile("@vue/compiler-ssr", source, {
    ...effectiveOptions, comments: false,
  });
  return {
    id, source, code, sourceSha256: hash(source), codeSha256: hash(code),
    ssrCode, ssrCodeSha256: hash(ssrCode),
    ssrCodeWithoutComments, ssrCodeWithoutCommentsSha256: hash(ssrCodeWithoutComments),
    warnings, hoistStatic, attributeValues: attributeValues(source),
  };
}));
const result = {
  schema: "vize.complete-entity-vue-reference",
  compiler: { name: "@vue/compiler-dom", version: domPackage.version, integrity: domIntegrity },
  ssrCompiler: { name: "@vue/compiler-ssr", version: ssrPackage.version, integrity: ssrIntegrity },
  options, fixtures,
};
const destination = process.argv[2];
assert(destination, "missing reference output path");
writeFileSync(destination, `${JSON.stringify(result, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(fixtures.map(({ id, sourceSha256, codeSha256, warnings }) => ({ id, sourceSha256, codeSha256, warnings })), null, 2)}\n`);
