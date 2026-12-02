import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Packet } from "./validation.ts";
import {
  assertPacket,
  assertWorker,
  call,
  condition as validCondition,
  environment,
  json,
  record,
  sha,
  string,
} from "./validation.ts";

const root = process.cwd();
const script = fileURLToPath(import.meta.url);
const helper = path.join(root, "npm/ui/scripts/source-quality/lint-sfc.ts");
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const write = (file: string, value: unknown) =>
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });
type Row = { shard: number; position: number; milliseconds: number; packet: Packet };
type Worker = { helperSha256: string; nativeToken: string; rows: Row[] };
const helpers = record(await import(pathToFileURL(helper).href));

function validatedWorker(file: string): Worker {
  const value = json(file);
  assertWorker(value);
  return value;
}

if (process.argv[2] === "--worker") {
  const index = Number(process.argv[3]),
    total = Number(process.argv[4]),
    destination = process.argv[5]!;
  const requireNative = createRequire(path.join(root, "npm/native/package.json"));
  const binding = record(requireNative("./index.js"));
  const rows: Row[] = [];
  await call(helpers, "lintSfcFiles", [
    (sourceValue: unknown, optionsValue: unknown) => {
      const source = string(sourceValue),
        options = record(optionsValue);
      string(options.filename);
      assert.equal(options.preset, "opinionated");
      assert.equal(options.typeAware, true);
      assert.equal(options.helpLevel, "short");
      const started = performance.now();
      const packet = call(binding, "lintPatinaSfc", [
        source,
        {
          ...options,
          customEventNameCasing: "camelCase",
          corsaPath: path.join(
            root,
            "node_modules/@typescript",
            `typescript-${process.platform}-${process.arch}`,
            "lib/tsc",
          ),
        },
      ]);
      assertPacket(packet);
      rows.push({
        shard: index,
        position: rows.length,
        milliseconds: performance.now() - started,
        packet,
      });
      return packet;
    },
    "npm/ui/src",
    { index, total },
  ]);
  write(destination, {
    helperSha256: sha256(fs.readFileSync(helper)),
    nativeToken: sha(call(binding, "getNativeBuildToken", []), 32),
    rows,
  } satisfies Worker);
} else if (process.argv[2] === "--single-probe") {
  const condition = validCondition(process.argv[3]);
  assert.ok(["A1", "B"].includes(condition));
  // One semantic probe represents one of the real UI run's derived shards;
  // it is not a throughput sample and does not alter the production helper.
  const cpus = availableParallelism(),
    shards = Math.min(8, cpus);
  const env =
    condition === "B"
      ? environment(call(helpers, "sfcLintWorkerEnvironment", [process.env, 0, shards, cpus]))
      : process.env;
  const child = spawn(
    process.execPath,
    [process.argv[4]!, "--adversarial", process.argv[5]!, process.argv[6]!],
    { env, stdio: "inherit" },
  );
  const [status, signal] = await once(child, "exit");
  assert.equal(signal, null);
  assert.equal(status, 0);
} else {
  assert.equal(process.argv[2], "--corpus");
  const condition = validCondition(process.argv[3]);
  assert.ok(["A1", "A2", "B"].includes(condition));
  const destination = process.argv[4]!;
  const cpus = availableParallelism();
  const total = Math.min(8, cpus);
  const workers = await Promise.all(
    Array.from({ length: total }, async (_, index) => {
      const file = `${destination}.worker-${index}.json`;
      const env =
        condition === "B"
          ? environment(
              call(helpers, "sfcLintWorkerEnvironment", [process.env, index, total, cpus]),
            )
          : { ...process.env, VIZE_UI_SFC_LINT_SHARD: `${index}/${total}` };
      const child = spawn(
        process.execPath,
        [script, "--worker", String(index), String(total), file],
        { env, stdio: "inherit" },
      );
      try {
        const [status, signal] = await once(child, "exit");
        return {
          index,
          status,
          signal,
          goBudget: env.GOMAXPROCS ?? null,
          result: fs.existsSync(file) ? validatedWorker(file) : null,
        };
      } catch (error) {
        return {
          index,
          status: null,
          signal: null,
          goBudget: env.GOMAXPROCS ?? null,
          result: null,
          error: error instanceof Error ? error.name : typeof error,
        };
      }
    }),
  );
  const rows = workers
    .flatMap((worker) => worker.result?.rows ?? [])
    .sort((left, right) => left.packet.filename.localeCompare(right.packet.filename));
  write(destination, {
    condition,
    helperSha256: sha256(fs.readFileSync(helper)),
    cpus,
    shards: total,
    workers,
    rows,
  });
  assert.ok(
    workers.every((worker) => worker.status === 0 && worker.result !== null),
    "every worker must finish exactly once",
  );
}
