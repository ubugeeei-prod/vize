import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const helper = path.dirname(fileURLToPath(import.meta.url));
test("selected binding preload preserves unrelated modules and refuses token/source custody changes", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "vize-balanced-preload-"));
  try {
    const image = path.join(root, "image.cjs"),
      wrapper = path.join(root, "wrapper.cjs"),
      other = path.join(root, "other.cjs"),
      receipt = path.join(root, "receipt.json"),
      source = path.join(root, "source.jsx"),
      counters = path.join(root, "calls.jsonl");
    writeFileSync(
      image,
      'module.exports={getNativeBuildToken:()=>"test-token",lintPatinaSfc:(source)=>source};\n',
    );
    writeFileSync(
      wrapper,
      'throw new Error("selected wrapper must use its authenticated cache slot");\n',
    );
    writeFileSync(other, "module.exports=42;\n");
    writeFileSync(receipt, JSON.stringify({ identity: { token: "test-token" } }));
    writeFileSync(source, "frozen é🙂 source");
    const filenames = path.join(root, "filenames.json");
    writeFileSync(
      filenames,
      JSON.stringify([
        source,
        ...Array.from({ length: 999 }, (_, index) => path.join(root, `${index}.jsx`)),
      ]),
    );
    const env = {
      ...process.env,
      VIZE_BALANCED_IMAGE: image,
      VIZE_BALANCED_RECEIPT: receipt,
      VIZE_BALANCED_NATIVE_WRAPPER: wrapper,
      VIZE_BALANCED_COUNTERS: counters,
      VIZE_BALANCED_PREFLIGHT_SOURCE: source,
      VIZE_BALANCED_PREFLIGHT_FILENAMES: filenames,
      VIZE_BALANCED_PREFLIGHT_IDENTITIES: path.join(root, "binding.jsonl"),
    };
    const script = `const a=require('node:assert/strict');const b=require(${JSON.stringify(wrapper)});a.equal(require(${JSON.stringify(other)}),42);a.equal(b.lintPatinaSfc('frozen é🙂 source',{filename:${JSON.stringify(source)},enabledRules:['fixed']}),'frozen é🙂 source');`;
    const invoke = (code: string) =>
      spawnSync(process.execPath, ["--require", path.join(helper, "preload.cts"), "-e", code], {
        env,
        encoding: "utf8",
        timeout: 10000,
      });
    assert.equal(invoke(script).status, 0);
    const rows = readFileSync(counters, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { calls: number; files: number; rules: string[] });
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.calls, 1);
    assert.equal(rows[0]?.files, 1);
    assert.deepEqual(rows[0]?.rules, ['["fixed"]']);
    assert.notEqual(invoke(script.replace("frozen é🙂 source", "changed")).status, 0);
    const alias = path.join(root, "same-bytes-outside-set.jsx");
    writeFileSync(alias, "frozen é🙂 source");
    assert.notEqual(
      invoke(script.replace(JSON.stringify(source), JSON.stringify(alias))).status,
      0,
    );
    writeFileSync(filenames, JSON.stringify(Array.from({ length: 1000 }, () => source)));
    assert.notEqual(invoke(script).status, 0);
    writeFileSync(
      filenames,
      JSON.stringify([
        source,
        ...Array.from({ length: 999 }, (_, index) => path.join(root, `${index}.jsx`)),
      ]),
    );
    writeFileSync(receipt, JSON.stringify({ identity: { token: "wrong" } }));
    assert.notEqual(invoke(script).status, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("pinned JS packing has no subprocess command capability", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "vize-balanced-pack-guard-"));
  try {
    const ledger = path.join(root, "processes.jsonl");
    const result = spawnSync(
      process.execPath,
      [
        "--require",
        path.join(helper, "build-guard.cts"),
        "-e",
        "const a=require('node:assert/strict');a.throws(()=>require('node:child_process').spawnSync('cargo',['build']),/may not execute spawnSync/);",
      ],
      {
        env: { ...process.env, VIZE_BALANCED_BUILD_LOG: ledger },
        encoding: "utf8",
        timeout: 10000,
      },
    );
    assert.equal(result.status, 0, result.stderr);
    const entries = readFileSync(ledger, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    assert.equal(entries.length, 2);
    assert.equal(entries[1]?.denied, "spawnSync");
    assert.deepEqual(entries[1]?.arguments, ["cargo", "build"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
