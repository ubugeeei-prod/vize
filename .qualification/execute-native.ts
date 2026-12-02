/** Integrity-only child: unchanged CLI bytes, with cache witnesses captured before cleanup. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const [binary, witness, ...args] = process.argv.slice(2);
assert(binary && witness && args.length > 0, "expected normal CLI, witness owner and CLI argv");
assert.equal(existsSync(witness), false, "fresh witness owner required");
const witnessPhysical = join(realpathSync(dirname(resolve(witness))), basename(witness));
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const cliBefore = digest(readFileSync(binary));
const roots = Object.fromEntries(
  ["VIZE_CANON_CACHE_ROOT", "XDG_CACHE_HOME", "TMPDIR"].map((name) => {
    const root = process.env[name];
    assert(root, `missing supported ${name}`);
    const resolved = realpathSync(root);
    const distance = relative(resolved, witnessPhysical);
    assert(
      isAbsolute(distance) || distance === ".." || distance.startsWith(`..${sep}`),
      "witness must survive outside disposable caches",
    );
    return [name, resolved];
  }),
);
const before = Object.fromEntries(
  Object.entries(roots).map(([name, root]) => [name, readdirSync(root)]),
);
assert(
  Object.values(before).every((entries) => entries.length === 0),
  "control must start empty",
);
const run = spawnSync(binary, args, { maxBuffer: 128 * 1024 * 1024 });
mkdirSync(witnessPhysical);
writeFileSync(join(witnessPhysical, "stdout.bin"), run.stdout ?? Buffer.alloc(0));
writeFileSync(join(witnessPhysical, "stderr.bin"), run.stderr ?? Buffer.alloc(0));
const files: { root: string; path: string; bytes: number; sha256: string; key: string | null }[] =
  [];
for (const [name, root] of Object.entries(roots)) {
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory).sort()) {
      const path = join(directory, entry);
      const info = lstatSync(path);
      if (info.isSymbolicLink()) continue;
      if (info.isDirectory()) walk(path);
      else if (info.isFile() && entry.endsWith(".tsbuildinfo")) {
        const bytes = readFileSync(path);
        const local = relative(root, path);
        const target = join(witnessPhysical, "cache-files", name, local);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, bytes);
        let key: string | null = null;
        if (entry.endsWith(".receipt.tsbuildinfo")) {
          const receipt: unknown = JSON.parse(bytes.toString("utf8"));
          assert(receipt !== null && typeof receipt === "object" && "key" in receipt);
          assert(typeof receipt.key === "string" && receipt.key.length > 0, "missing receipt key");
          key = receipt.key;
        }
        files.push({
          root: name,
          path: local.split(sep).join("/"),
          bytes: bytes.length,
          sha256: digest(bytes),
          key,
        });
      }
    }
  };
  walk(root);
}
const cliAfter = digest(readFileSync(binary));
writeFileSync(
  join(witnessPhysical, "cache-witness.json"),
  JSON.stringify(
    {
      purpose: "cache integrity only; Node wrapper/capture overhead is not product latency",
      binary: realpathSync(binary),
      cliBefore,
      cliAfter,
      args,
      roots,
      before,
      files,
      child: { status: run.status, signal: run.signal, error: run.error?.message ?? null },
    },
    null,
    2,
  ) + "\n",
);
process.stdout.write(run.stdout ?? Buffer.alloc(0));
process.stderr.write(run.stderr ?? Buffer.alloc(0));
process.exitCode = run.status ?? 1;
