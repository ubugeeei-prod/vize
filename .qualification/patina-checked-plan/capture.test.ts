import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { capture } from "./capture.ts";

const options = { skip: process.platform !== "linux" };
async function fixture(script: string, seconds = 30) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "canon-fixed-capture-"));
  const result = await capture({
    evidence: root,
    label: "probe",
    argv: [process.execPath, "-e", script],
    cwd: root,
    env: process.env,
    deadline: Date.now() + seconds * 1000,
  });
  return {
    result,
    read: (suffix: string) => fs.readFileSync(path.join(root, `probe.${suffix}`)),
    close: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}
test(
  "Linux zero-exit FD capture accepts genuine complete output without a survivor",
  options,
  async () => {
    const f = await fixture(
      "process.stdout.write('healthy\\n'); process.stderr.write('healthy-stderr\\n');",
    );
    try {
      assert.equal(f.result.passed, true);
      assert.equal(f.result.code, 0);
      assert.equal(f.read("status").toString(), "0\n");
      assert.equal(f.read("stdout").toString(), "healthy\n");
      assert.equal(f.read("stderr").toString(), "healthy-stderr\n");
      assert.equal(f.result.drained, true);
    } finally {
      f.close();
    }
  },
);
test("Linux FD capture retains invalid UTF-8 and original nonzero status", options, async () => {
  const f = await fixture(
    "process.stdout.write(Buffer.from([255,0])); process.stderr.write('stderr\\n'); process.exitCode=7;",
  );
  try {
    assert.equal(f.result.passed, false);
    assert.equal(f.result.code, 7);
    assert.deepEqual(f.read("stdout"), Buffer.from([0xff, 0]));
    assert.equal(f.read("stderr").toString(), "stderr\n");
    assert.equal(f.read("status").toString(), "7\n");
    assert.equal(f.result.drained, true);
  } finally {
    f.close();
  }
});
test(
  "Linux work deadline terminates the owned group and retains timeout status",
  options,
  async () => {
    const f = await fixture("setInterval(()=>{},1000)", 2);
    try {
      assert.equal(f.result.passed, false);
      assert.equal(f.result.code, 124);
      assert.equal(f.read("status").toString(), "124\n");
      assert.equal(f.result.drained, true);
    } finally {
      f.close();
    }
  },
);
test(
  "Linux successful leader with an owned survivor remains a failed capture",
  options,
  async () => {
    const f = await fixture(
      "require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'}).unref();",
    );
    try {
      assert.equal(f.result.passed, false);
      assert.equal(f.result.code, 0);
      assert.equal(f.read("status").toString(), "0\n");
      assert.equal(f.result.drained, true);
      const raw: unknown = JSON.parse(f.read("group.json").toString());
      assert(raw && typeof raw === "object" && "neededCleanup" in raw);
      assert.equal(raw.neededCleanup, true);
    } finally {
      f.close();
    }
  },
);
