import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { writeRunReceipt } from "../../tools/benchmarks/scripts/typecheck-scaling-receipt.ts";

void test("scaling evidence preserves complete output and a compact receipt", () => {
  const out = mkdtempSync(join(tmpdir(), "vize-scaling-evidence-"));
  try {
    writeRunReceipt({
      out,
      tool: "vize-check-servers-1",
      tag: "topology",
      phase: "sample 1",
      bin: "/vize",
      args: ["check"],
      cwd: "/project",
      cacheDir: "/cache",
      timed: true,
      nodeOptions: "--max-old-space-size=98304",
      run: {
        output: { status: 0, stdout: "diagnostics\n", stderr: "timing\n" },
        wallMs: 12,
        cpuMs: 30,
        maxRssKb: 4096,
      },
    });
    const raw = join(out, "raw", "topology");
    assert.equal(readFileSync(join(raw, "sample-1.stdout"), "utf8"), "diagnostics\n");
    assert.equal(readFileSync(join(raw, "sample-1.stderr"), "utf8"), "timing\n");
    const receipt = JSON.parse(readFileSync(join(raw, "sample-1.json"), "utf8"));
    assert.equal(receipt.tool, "vize-check-servers-1");
    assert.deepEqual(receipt.env, {
      FORCE_COLOR: "0",
      NO_COLOR: "1",
      NODE_OPTIONS: "--max-old-space-size=98304",
      XDG_CACHE_HOME: "/cache",
      TMPDIR: "/cache",
      NODE_DISABLE_COMPILE_CACHE: "1",
      VIZE_CONFIG_CACHE: "0",
    });
    assert.equal("stdout" in receipt, false);
    assert.equal("stderr" in receipt, false);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
