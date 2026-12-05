import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { test } from "node:test";

const callUrl = new URL("./frozen/call69/run.mjs", import.meta.url);
const protocolUrl = new URL("./frozen/protocol7/verify.mjs", import.meta.url);

function declarations(url, boundary) {
  const source = fs.readFileSync(url, "utf8");
  const end = source.indexOf(boundary);
  assert(end >= 0, "known pure declaration boundary");
  return source
    .slice(0, end)
    .replace(/^import .*;\n/gm, "")
    .replaceAll("import.meta.url", JSON.stringify(url.href));
}

function sandbox(extra = {}) {
  return { assert, fs, path, createHash, Buffer, URL, TextDecoder, fileURLToPath, ...extra };
}

function incomingExpected() {
  const source = fs.readFileSync(callUrl, "utf8");
  const start = source.indexOf('check(row, "library incoming import expansion"');
  const end = source.indexOf("\n      if (opened)", start);
  assert(start >= 0 && end > start, "exact production incoming vector");
  let captured;
  vm.runInNewContext(
    declarations(callUrl, 'if (process.argv.includes("--self-check"))') + source.slice(start, end),
    sandbox({
      row: {},
      incoming: [],
      uri: (file) => `file:///workspace/${file}`,
      check(_row, _label, _actual, expected) {
        captured = JSON.parse(JSON.stringify(expected));
      },
    }),
  );
  return captured;
}

function diagnosticHelpers() {
  const source = fs.readFileSync(protocolUrl, "utf8");
  const entry = "await run(JSON.parse(fs.readFileSync(process.argv[2],'utf8')));";
  assert(source.includes(entry), "exact ordinary runner entry point");
  let helpers;
  vm.runInNewContext(
    source
      .replace(/^import .*;\n/gm, "")
      .replaceAll("import.meta.url", JSON.stringify(protocolUrl.href))
      .replace(entry, "probe({syntax,wrong,tuple});"),
    sandbox({
      process: { argv: ["node", "verify.mjs", "pure-config.json"] },
      probe(value) {
        helpers = value;
      },
    }),
  );
  assert(helpers);
  return helpers;
}

const own = (value) => JSON.parse(JSON.stringify(value));
const range = (line, start, end) => ({
  start: { line, character: start },
  end: { line, character: end },
});

test("both original incoming vectors select declarations despite repeated template calls", () => {
  assert.deepEqual(incomingExpected(), [
    {
      name: "caller",
      uri: "file:///workspace/App.vue",
      selection: range(2, 9, 15),
      fromRanges: [range(2, 27, 34)],
    },
    {
      name: "closedCaller",
      uri: "file:///workspace/Closed.vue",
      selection: range(2, 9, 21),
      fromRanges: [range(2, 33, 40)],
    },
  ]);
});

test("the unchanged unique-span guard rejects the two ambiguous old markers", () => {
  vm.runInNewContext(
    declarations(callUrl, 'if (process.argv.includes("--self-check"))') +
      `
      for (const [name, marker] of [["App.vue", "caller()"], ["Closed.vue", "closedCaller()"]]) {
        assert.throws(() => span(sources[name], marker, marker), /unique marker/);
      }`,
    sandbox(),
  );
});

test("ordinary protocol entry can access complete syntax and carry vectors before any await", () => {
  const { syntax, wrong } = diagnosticHelpers();
  const fixture = JSON.parse(
    fs.readFileSync(new URL("./frozen/protocol7/original-inputs.json", import.meta.url)),
  );
  const source = fixture.files.find((file) => file.file === "src/Parent.vue").text;
  const parsed = source.replace("cou step;", "const wrong: number = doubled;");
  const changed = parsed.replace("  const wrong", "  cou step;\n  const wrong");
  const syntaxAt = {
    source: "vize/types",
    code: 1434,
    message: "Unexpected keyword or identifier.",
    range: range(6, 2, 5),
  };
  const errors = (line) => [
    {
      source: "vize/types",
      code: 2322,
      message: "Type 'ComputedRef<number>' is not assignable to type 'number'.",
      range: range(line, 8, 13),
    },
    {
      source: "vize/types",
      code: 6133,
      message: "'wrong' is declared but its value is never read.",
      range: range(line, 8, 13),
    },
  ];
  assert.deepEqual(own([syntax(source)]), [syntaxAt]);
  assert.deepEqual(own(wrong(parsed)), errors(6));
  assert.deepEqual(own([syntax(changed), ...wrong(changed)]), [syntaxAt, ...errors(7)]);
});

test("protocol helpers retain UTF16 positions and the existing diagnostic tuple projection", () => {
  const { syntax, wrong, tuple } = diagnosticHelpers();
  assert.deepEqual(own(syntax("🌱cou").range), range(0, 2, 5));
  assert.deepEqual(own(wrong("🌱wrong").map((item) => item.range)), [
    range(0, 2, 7),
    range(0, 2, 7),
  ]);
  assert.deepEqual(
    own(tuple([{ message: "whole message", range: range(0, 0, 1), extra: { opaque: true } }])),
    [{ source: "", code: null, message: "whole message", range: range(0, 0, 1) }],
  );
});

test("both existing parser-only self-checks still run without a public executable or SDK", () => {
  for (const [url, flag] of [
    [callUrl, "--self-check"],
    [protocolUrl, "--parser-check"],
  ]) {
    const result = spawnSync(process.execPath, [fileURLToPath(url), flag], {
      encoding: "utf8",
      timeout: 10000,
    });
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    assert.equal(result.status, 0, result.stderr);
  }
});
