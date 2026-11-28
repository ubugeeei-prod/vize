import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("passive capture preserves synchronous bytes, failure exit and thrown error payload", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "unsafe-capture-control-"));
  try {
    const code = `
      import assert from 'node:assert/strict';
      import {spawnSync,execFileSync} from 'node:child_process';
      const args=['-e', 'process.stdout.write("whole-out");process.stderr.write("whole-err");process.exit(17)'];
      const raw=spawnSync(process.execPath,args,{encoding:'utf8'});
      assert.equal(raw.status,17);assert.equal(raw.signal,null);
      assert.equal(raw.stdout,'whole-out');assert.equal(raw.stderr,'whole-err');
      assert.throws(()=>execFileSync(process.execPath,args,{stdio:'pipe'}),e=>e.status===17&&e.stdout.toString()==='whole-out'&&e.stderr.toString()==='whole-err');
      process.stdout.write('unchanged');
    `;
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        path.join(import.meta.dirname, "capture-child.ts"),
        "--input-type=module",
        "-e",
        code,
      ],
      {
        encoding: "utf8",
        env: { ...process.env, UNSAFE_BASELINE_CHILD_CAPTURE: root },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "unchanged");
    const records = fs
      .readdirSync(root, { recursive: true })
      .filter((file): file is string => typeof file === "string" && file.endsWith(".json"));
    assert.equal(records.length, 2);
    for (const name of records) {
      const value = JSON.parse(fs.readFileSync(path.join(root, name), "utf8")) as {
        status: number;
        stdout_bytes: number;
        stderr_bytes: number;
      };
      assert.equal(value.status, 17);
      assert.equal(value.stdout_bytes, 9);
      assert.equal(value.stderr_bytes, 9);
      assert.equal(
        fs.readFileSync(path.join(root, name.replace(/json$/u, "stdout")), "utf8"),
        "whole-out",
      );
      assert.equal(
        fs.readFileSync(path.join(root, name.replace(/json$/u, "stderr")), "utf8"),
        "whole-err",
      );
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("capture retains null status for real spawn failure and signal termination", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "unsafe-capture-null-"));
  try {
    const code = `
      import assert from 'node:assert/strict';
      import {spawnSync} from 'node:child_process';
      const missing=spawnSync(${JSON.stringify(path.join(root, "missing-command"))},[]);
      assert.equal(missing.status,null);assert.equal(missing.signal,null);assert.equal(missing.error.code,'ENOENT');
      const killed=spawnSync(process.execPath,['-e','process.kill(process.pid,"SIGTERM")']);
      assert.equal(killed.status,null);assert.equal(killed.signal,'SIGTERM');
    `;
    const child = spawnSync(
      process.execPath,
      [
        "--import",
        path.join(import.meta.dirname, "capture-child.ts"),
        "--input-type=module",
        "-e",
        code,
      ],
      {
        encoding: "utf8",
        env: { ...process.env, UNSAFE_BASELINE_CHILD_CAPTURE: root },
      },
    );
    assert.equal(child.status, 0, child.stderr);
    const records = fs
      .readdirSync(root, { recursive: true })
      .filter((file): file is string => typeof file === "string" && file.endsWith(".json"))
      .map(
        (file) =>
          JSON.parse(fs.readFileSync(path.join(root, file), "utf8")) as {
            status: unknown;
            signal: unknown;
            error: { code: unknown } | null;
          },
      );
    assert.equal(records.length, 2);
    for (const record of records) assert.equal(record.status, null);
    assert.ok(records.some((record) => record.signal === "SIGTERM" && record.error === null));
    assert.ok(records.some((record) => record.signal === null && record.error?.code === "ENOENT"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
