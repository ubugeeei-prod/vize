import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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
        rolldownOptions: {
          external: ["vue"],
          treeshake: { moduleSideEffects: "no-external" },
          output: { comments: false, minify: true },
        },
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

/** Build local owned sources, with no distribution-package sideEffects declaration to mask regressions. */
async function bundleOwned(file: string, unused = false): Promise<{ code: string; css: string }> {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-lib-owned-bundle-"));
  try {
    const sourceRoot = path.join(directory, "src");
    cpSync(path.dirname(file), sourceRoot, {
      recursive: true,
      filter: (source) => statSync(source).isDirectory() || /\.(?:ts|vue)$/.test(source),
    });
    const entry = JSON.stringify(path.join(sourceRoot, path.basename(file)).replaceAll("\\", "/"));
    return await bundle(
      unused ? `import ${entry}; export const present = true;` : `export * from ${entry};`,
    );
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
  const code = await bundleOwned(entry, true);
  const baseline = await bundle("export const present = true;");
  assert.deepEqual(code, baseline);
});

void test("the unused-source check detects side effects even under a sideEffects: false package", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-lib-effect-witness-"));
  try {
    writeFileSync(
      path.join(directory, "package.json"),
      JSON.stringify({ type: "module", sideEffects: false }),
    );
    writeFileSync(
      path.join(directory, "effect.ts"),
      'globalThis.console.log("source side effect witness");',
    );
    const { code } = await bundleOwned(path.join(directory, "effect.ts"), true);
    assert.match(code, /source side effect witness/);
    assert.notDeepEqual({ code, css: "" }, await bundle("export const present = true;"));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

const sourceBudgets = [
  ["state", "atom", 600, 350],
  ["state", "create-store", 3000, 1300],
  ["state", "use-atom", 600, 350],
  ["fetch", "create-fetch", 3500, 1600],
  ["fetch", "use-fetch", 1800, 850],
  ["query", "define-query", 1800, 850],
  ["query", "create-query-client", 6500, 2400],
  ["query", "use-query", 2200, 1000],
  ["query", "use-mutation", 1800, 850],
  ["validation", "schema", 1000, 550],
  ["validation", "use-validation", 1800, 850],
] as const;

for (const [name, entry, rawBudget, gzipBudget] of sourceBudgets) {
  void test(`${name}/${entry} stays within its independent production budget`, async (t) => {
    const file = path.join(root, "npm/lib", name, "src", `${entry}.ts`);
    const { code } = await bundleOwned(file);
    withinBudget(code, rawBudget, gzipBudget);
    t.diagnostic(
      `${name}/${entry}: ${Buffer.byteLength(code)} bytes, ${gzipSync(code).length} gzip bytes; Vue external`,
    );
    const unused = await bundleOwned(file, true);
    assert.deepEqual(unused, await bundle("export const present = true;"));
  });
}

void test("the dialog includes native interactions without a theme or other library code", async (t) => {
  const file = path.join(root, "npm/lib/dialog/src/dialog.vue");
  const { descriptor } = parse(readFileSync(file, "utf8"), { filename: file });
  const compiled = compileScript(descriptor, { id: "vize-dialog", inlineTemplate: true });
  const { code, css } = await bundle(
    compiled.content,
    descriptor.styles
      .map(
        (style) =>
          compileStyle({ source: style.content, filename: file, id: "vize-dialog", scoped: true })
            .code,
      )
      .join("\n"),
  );
  withinBudget(code, 3500, 1500);
  assert.match(css, /^(?:\s|\/\*\$vite\$:\d+\*\/)*$/);
  t.diagnostic(
    `dialog: ${Buffer.byteLength(code)} bytes, ${gzipSync(code).length} gzip bytes, ${Buffer.byteLength(css)} CSS bytes; Vue external`,
  );
});

for (const name of ["button", "dialog"]) {
  void test(`an unused compiled ${name} adds no JavaScript`, async () => {
    const file = path.join(root, "npm/lib", name, "src", `${name}.vue`);
    const { descriptor } = parse(readFileSync(file, "utf8"), { filename: file });
    const compiled = compileScript(descriptor, { id: `vize-${name}`, inlineTemplate: true });
    const directory = mkdtempSync(path.join(tmpdir(), "vize-lib-component-bundle-"));
    try {
      const module = path.join(directory, "component.ts");
      writeFileSync(module, compiled.content);
      assert.deepEqual(
        await bundleOwned(module, true),
        await bundle("export const present = true;"),
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
}
