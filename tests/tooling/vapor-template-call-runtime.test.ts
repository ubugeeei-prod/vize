import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  asArray,
  asRecord,
  at,
  readJson,
  type JsonRecord,
} from "../../tools/support/json-value.ts";

const capture = process.env.VIZE_NATIVE_VAPOR_TEMPLATE_CALL_CAPTURE;
const output = process.env.VIZE_NATIVE_VAPOR_TEMPLATE_CALL_RUNTIME_CAPTURE;
if (process.env.VIZE_NATIVE_VAPOR_REQUIRE_CAPTURE === "1") assert.ok(capture && output);
const root = fileURLToPath(new URL("../../", import.meta.url));

test(
  "source-built original Vapor template calls and independent Vue modules mount without proxy warnings",
  { skip: !capture },
  () => {
    assert.ok(capture && output);
    const receipts: JsonRecord[] = [];
    for (const mode of ["development", "production"]) {
      const directory = `${output}.${mode}`;
      const child: SpawnSyncReturns<string> = spawnSync(
        process.execPath,
        [
          fileURLToPath(new URL("./support/vapor-template-call-runtime.ts", import.meta.url)),
          capture,
          path.join(
            root,
            "tests/_fixtures/differential/compiler/vapor-template-calls-14745/runtime",
          ),
          directory,
          mode,
        ],
        { cwd: root, encoding: "utf8", timeout: 60_000, maxBuffer: 8 * 1024 * 1024 },
      );
      fs.writeFileSync(`${output}.${mode}.stdout`, child.stdout ?? "");
      fs.writeFileSync(`${output}.${mode}.stderr`, child.stderr ?? "");
      fs.writeFileSync(
        `${output}.${mode}.process.json`,
        JSON.stringify(
          { status: child.status, signal: child.signal, error: child.error?.message ?? null },
          null,
          2,
        ) + "\n",
      );
      assert.ifError(child.error);
      assert.equal(child.signal, null);
      assert.equal(child.status, 0, child.stderr);
      const receipt = asRecord(readJson(path.join(directory, "receipt.json")));
      assert.equal(asArray(receipt.rows).length, mode === "development" ? 52 : 26);
      assert.equal(at(receipt, "runtime", "version"), "3.6.0-rc.19");
      if (process.env.GITHUB_SHA) assert.equal(receipt.sourceHead, process.env.GITHUB_SHA);
      receipts.push(receipt);
    }
    fs.writeFileSync(output, JSON.stringify({ runtimes: receipts }, null, 2) + "\n");
  },
);
