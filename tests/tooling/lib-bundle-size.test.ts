import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { gzipSync } from "node:zlib";

import { compileScript, compileStyle, parse } from "@vue/compiler-sfc";
import { build } from "vite";

const root = path.resolve(import.meta.dirname, "../..");

/** Measure production ESM while the application's existing Vue runtime stays external. */
async function bundle(source: string, css?: string): Promise<{ code: string; css: string }> {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-lib-bundle-"));
  try {
    const entry = path.join(directory, "entry.ts");
    writeFileSync(entry, css === undefined ? source : `import "./style.css";\n${source}`);
    if (css !== undefined) writeFileSync(path.join(directory, "style.css"), css);
    const result = await build({
      configFile: false,
      root: directory,
      logLevel: "silent",
      build: {
        write: false,
        target: "es2022",
        minify: true,
        reportCompressedSize: false,
        lib: { entry, formats: ["es"], cssFileName: "style" },
        rolldownOptions: { external: ["vue"], output: { comments: false, minify: true } },
      },
    });
    const [output] = Array.isArray(result) ? result : [result];
    assert.ok(output && "output" in output);
    return {
      code: output.output
        .filter((file) => file.type === "chunk")
        .map((file) => file.code)
        .join("\n"),
      css: output.output
        .filter((file) => file.type === "asset")
        .filter((file) => file.fileName.endsWith(".css"))
        .map((file) =>
          typeof file.source === "string" ? file.source : Buffer.from(file.source).toString(),
        )
        .join("\n"),
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function withinBudget(code: string, raw: number, gzip: number): void {
  assert.ok(Buffer.byteLength(code) <= raw, `${Buffer.byteLength(code)} bytes exceeds ${raw}`);
  const compressed = gzipSync(code).length;
  assert.ok(compressed <= gzip, `${compressed} gzip bytes exceeds ${gzip}`);
  assert.doesNotMatch(code, /@vizejs\/|node:|node_modules/);
}

void test("event subscriptions have a small standalone production bundle", async (t) => {
  const source = readFileSync(path.join(root, "npm/lib/events/src/use-event-listener.ts"), "utf8");
  const { code } = await bundle(source);
  t.diagnostic(
    `events: ${Buffer.byteLength(code)} bytes, ${gzipSync(code).length} gzip bytes; Vue external`,
  );
  withinBudget(code, 1024, 600);
  assert.match(code, /from[" ]+vue[" ]|from[" ]+["']vue["']/);
});

void test("the button ships native behavior within its budget and no initial theme CSS", async (t) => {
  const file = path.join(root, "npm/lib/button/src/button.vue");
  const { descriptor } = parse(readFileSync(file, "utf8"), { filename: file });
  const compiled = compileScript(descriptor, { id: "vize-button", inlineTemplate: true });
  const styles: string[] = [];
  for (const style of descriptor.styles) {
    const css = compileStyle({
      source: style.content,
      filename: file,
      id: "vize-button",
      scoped: true,
    });
    assert.deepEqual(css.errors, []);
    styles.push(css.code);
  }
  const { code, css } = await bundle(compiled.content, styles.join("\n"));
  withinBudget(code, 1536, 800);
  assert.match(css, /^(?:\s|\/\*\$vite\$:\d+\*\/)*$/, "only Vite transport markers remain");
  assert.ok(Buffer.byteLength(css) <= 32);
  t.diagnostic(
    `button: ${Buffer.byteLength(code)} bytes, ${gzipSync(code).length} gzip bytes, ${Buffer.byteLength(css)} CSS bytes; Vue external`,
  );
});

void test("an unused subscription adds no implementation code to the application", async () => {
  const entry = path.join(root, "npm/lib/events/src/use-event-listener.ts").replaceAll("\\", "/");
  const code = await bundle(
    `import { useEventListener } from ${JSON.stringify(entry)};\nexport const present = true;`,
  );
  const baseline = await bundle("export const present = true;");
  assert.deepEqual(code, baseline);
});
