/** Transport fault tests; these deliberately do not qualify a normal CLI. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const child = fileURLToPath(new URL("./execute-native.ts", import.meta.url));
const fixture = fileURLToPath(new URL("./fixture-native.ts", import.meta.url));

for (const mode of ["valid", "signal", "bad-key", "inside-cache"] as const)
  test(`cache capture transport: ${mode}`, () => {
    const owner = mkdtempSync(join(tmpdir(), "vize-native-capture-test-"));
    try {
      const env = { ...process.env };
      for (const [name, directory] of [
        ["VIZE_CANON_CACHE_ROOT", "canon"],
        ["XDG_CACHE_HOME", "xdg"],
        ["TMPDIR", "tmp"],
      ] as const) {
        env[name] = join(owner, directory);
        mkdirSync(env[name]);
      }
      const witness = join(
        mode === "inside-cache" ? String(env.VIZE_CANON_CACHE_ROOT) : owner,
        "witness",
      );
      const run = spawnSync(process.execPath, [child, process.execPath, witness, fixture, mode], {
        env,
        maxBuffer: 1024 * 1024,
      });
      assert.equal(run.signal, null);
      assert.equal(run.error, undefined);
      assert.equal(run.status, 1);
      if (mode === "valid") {
        assert.deepEqual(run.stdout, Buffer.from([0, 255, 10]));
        assert.equal(run.stderr.toString(), "first\n  second\nfirst\n");
        assert.deepEqual(readFileSync(join(witness, "stdout.bin")), run.stdout);
        assert.deepEqual(readFileSync(join(witness, "stderr.bin")), run.stderr);
        const receipt: unknown = JSON.parse(
          readFileSync(join(witness, "cache-witness.json"), "utf8"),
        );
        assert(receipt && typeof receipt === "object" && "files" in receipt);
        assert(Array.isArray(receipt.files));
        assert.equal(receipt.files.length, 2);
        assert.deepEqual(
          readFileSync(
            join(witness, "cache-files", "VIZE_CANON_CACHE_ROOT", "nested", "control.tsbuildinfo"),
          ),
          Buffer.from([0, 255, 10]),
        );
      } else if (mode === "signal") {
        const receipt: unknown = JSON.parse(
          readFileSync(join(witness, "cache-witness.json"), "utf8"),
        );
        assert(receipt && typeof receipt === "object" && "child" in receipt);
        assert(receipt.child && typeof receipt.child === "object" && "signal" in receipt.child);
        assert.equal(receipt.child.signal, "SIGTERM");
      } else {
        assert.match(
          run.stderr.toString(),
          mode === "bad-key" ? /missing receipt key/ : /outside disposable caches/,
        );
      }
    } finally {
      rmSync(owner, { recursive: true, force: true });
    }
  });
