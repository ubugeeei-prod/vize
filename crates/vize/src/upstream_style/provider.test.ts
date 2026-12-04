import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { diagnostic, diagnosticValue } from "./provider.ts";

await test("actual Node entry identity keeps eval and file imports pure while both direct entries read the request", () => {
  const directory =
    process.env.VIZE_UPSTREAM_ENTRY_CONTROLS ?? mkdtempSync(join(tmpdir(), "vize-entry-controls-"));
  mkdirSync(directory, { recursive: true });
  const provider = fileURLToPath(new URL("./provider.ts", import.meta.url));
  const providerUrl = new URL("./provider.ts", import.meta.url).href;
  const importerSource = readFileSync(
    new URL("./fixtures/provider-import.ts", import.meta.url),
    "utf8",
  );
  const importer = join(directory, "importer.mts");
  writeFileSync(importer, importerSource);
  const input = join(directory, "invalid-request.bin");
  writeFileSync(input, "invalid-json-before-any-provider-load");
  const cases: readonly { name: string; args: readonly string[]; status: number; pure: boolean }[] =
    [
      {
        name: "eval-entry",
        args: ["--input-type=module-typescript", "--eval", readFileSync(provider, "utf8")],
        status: 1,
        pure: false,
      },
      { name: "file-entry", args: [provider], status: 1, pure: false },
      { name: "file-import", args: [importer], status: 0, pure: true },
      {
        name: "eval-import",
        args: ["--input-type=module-typescript", "--eval", importerSource],
        status: 0,
        pure: true,
      },
    ];
  for (const selected of cases) {
    const stdout = join(directory, selected.name + ".stdout.bin");
    const stderr = join(directory, selected.name + ".stderr.bin");
    const fds: number[] = [];
    const before = Date.now();
    let result: ReturnType<typeof spawnSync>;
    try {
      fds.push(openSync(input, "r"));
      fds.push(openSync(stdout, "w"));
      fds.push(openSync(stderr, "w"));
      writeFileSync(
        join(directory, selected.name + ".started.json"),
        JSON.stringify({
          command: process.execPath,
          args: selected.args,
          before,
          timeoutMs: 3000,
          inputPath: input,
          providerUrl,
          importerSha256: createHash("sha256").update(importerSource).digest("hex"),
          providerPackageCallPermitted: false,
        }),
      );
      result = spawnSync(process.execPath, selected.args, {
        stdio: fds,
        timeout: 3000,
        env: { ...process.env, VIZE_UPSTREAM_ENTRY_PROVIDER_URL: providerUrl },
      });
    } finally {
      for (const fd of fds) closeSync(fd);
    }
    const out = readFileSync(stdout);
    const err = readFileSync(stderr);
    // Preserve raw bytes and actual status before decoding or asserting them.
    const status = {
      status: result.status,
      signal: result.signal,
      error: result.error?.message ?? null,
      after: Date.now(),
      stdoutSha256: createHash("sha256").update(out).digest("hex"),
      stderrSha256: createHash("sha256").update(err).digest("hex"),
    };
    writeFileSync(join(directory, selected.name + ".status.json"), JSON.stringify(status));
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    assert.equal(result.status, selected.status);
    if (selected.pure) {
      assert.equal(new TextDecoder("utf-8", { fatal: true }).decode(out), "pure-import");
      assert.equal(err.length, 0);
    } else {
      assert.equal(out.length, 0);
      const message = new TextDecoder("utf-8", { fatal: true }).decode(err);
      assert(message.includes("SyntaxError"));
      assert(message.includes("JSON.parse"));
      assert(message.includes("main"));
    }
  }
});

await test("native diagnostic tags distinguish undefined NaN both infinities strings and null in every slot", () => {
  const raw = [
    undefined,
    NaN,
    Infinity,
    -Infinity,
    "undefined",
    "NaN",
    "Infinity",
    "-Infinity",
    null,
    0,
  ];
  assert.deepEqual(diagnosticValue(raw), [
    { $native: "undefined" },
    { $native: "non-finite", value: "NaN" },
    { $native: "non-finite", value: "Infinity" },
    { $native: "non-finite", value: "-Infinity" },
    "undefined",
    "NaN",
    "Infinity",
    "-Infinity",
    null,
    0,
  ]);
});

await test("Less boundary extract slots and optional call fields retain absence text ordering and unmodified stacks", () => {
  const emitted: string[] = [];
  const native = {
    message: "native error",
    name: "LessError",
    stack: "first frame\nsecond frame",
    extract: [undefined, "original 雪😀 line", undefined],
    callLine: NaN,
    callExtract: undefined,
    toString() {
      return "full native text\nsecond line";
    },
  };
  assert.deepEqual(
    diagnostic(native, (text) => emitted.push(text)),
    {
      text: "full native text\nsecond line",
      message: "native error",
      name: "LessError",
      stack: "first frame\nsecond frame",
      fields: {
        extract: [{ $native: "undefined" }, "original 雪😀 line", { $native: "undefined" }],
        callLine: { $native: "non-finite", value: "NaN" },
        callExtract: { $native: "undefined" },
      },
    },
  );
  assert.deepEqual(emitted, ["full native text\nsecond line\n", "first frame\nsecond frame\n"]);
});

await test("raw native text and complete stack precede structured refusal while ordinary diagnostic JSON stays ordinary", () => {
  const emitted: string[] = [];
  const native = {
    message: "native",
    stack: "all frames",
    extract: [Symbol("unsupported")],
    toString() {
      return "native text";
    },
  };
  assert.throws(() => diagnostic(native, (text) => emitted.push(text)), /Expected an object/);
  assert.deepEqual(emitted, ["native text\n", "all frames\n"]);
  // Ordinary null/string/finite JSON stays ordinary diagnostic data.
  assert.deepEqual(diagnosticValue([null, "NaN", 1]), [null, "NaN", 1]);
});

await test("nested diagnostic objects preserve native values without changing ordinary JSON or raw text", () => {
  const emitted: string[] = [];
  const error = {
    input: { a: undefined, b: NaN, nested: [{ plus: Infinity, minus: -Infinity, ordinary: null }] },
    message: "nested native values",
    stack: "complete nested stack",
    toString() {
      return "complete nested native text";
    },
  };
  assert.deepEqual(
    diagnostic(error, (text) => emitted.push(text)),
    {
      text: "complete nested native text",
      message: "nested native values",
      name: null,
      stack: "complete nested stack",
      fields: {
        input: {
          a: { $native: "undefined" },
          b: { $native: "non-finite", value: "NaN" },
          nested: [
            {
              plus: { $native: "non-finite", value: "Infinity" },
              minus: { $native: "non-finite", value: "-Infinity" },
              ordinary: null,
            },
          ],
        },
      },
    },
  );
  assert.deepEqual(emitted, ["complete nested native text\n", "complete nested stack\n"]);
});
