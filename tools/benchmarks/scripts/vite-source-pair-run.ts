import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  array,
  object,
  number,
  prepared,
  read,
  tree,
  verifyHarness,
  verifyInstalled,
} from "./vite-source-pair-data.ts";
import { Cohorts } from "./vite-source-pair-cohorts.ts";
import { median, orders } from "./vite-source-pair-statistics.ts";
import { Interrupted, Runtime } from "./vite-source-pair-runtime.ts";

const preparedPath = path.resolve(process.argv[2]),
  p = prepared(read(preparedPath));
const output = path.join(path.dirname(preparedPath), "receipts");
assert.ok(!fs.existsSync(output), "never replace a prior complete or partial cohort");
const runtime = new Runtime(output),
  c = new Cohorts(p, output, runtime);
const scripts = path.dirname(fileURLToPath(import.meta.url));
try {
  c.save();
  assert.equal(process.platform, "linux");
  verifyHarness(p, path.dirname(scripts));
  verifyInstalled(p, true);
  assert.deepEqual(
    tree(path.join(p.consumer, "node_modules/@vizejs/vite-plugin/dist")),
    p.variants.head.files,
  );
  for (const [round, order] of orders.entries())
    for (const label of order) {
      const { stdout } = await runtime.run(
        [process.execPath, path.join(scripts, "vite-source-pair-micro.ts"), preparedPath, label],
        p.consumer,
        `micro-${round}-${label}`,
        {},
        false,
      );
      const parsed: unknown = JSON.parse(
          stdout
            .split("\n")
            .filter((line) => line.startsWith("{"))
            .at(-1) ?? "null",
        ),
        row = object(parsed);
      assert.equal(row.nativeToken, p.native.token);
      assert.equal(array(row.results).length, 8);
      c.micro.push(row);
      c.save();
    }
  const cells = [];
  for (const kind of ["direct", "absolute", "alias", "package"])
    for (const ssr of [false, true]) {
      const values = Object.fromEntries(
        orders[0].map((label) => [
          label,
          median(
            c.micro
              .filter((row) => row.label === label)
              .flatMap((row) =>
                array(row.results)
                  .map(object)
                  .filter((cell) => cell.kind === kind && cell.ssr === ssr)
                  .flatMap((cell) =>
                    array(cell.waves)
                      .map(object)
                      .filter((wave) => !wave.warmup)
                      .map((wave) => number(wave.ms)),
                  ),
              ),
          ),
        ]),
      );
      cells.push({
        kind,
        ssr,
        medians: values,
        promising:
          Math.max(values.head, values["head-control"]) <=
          0.98 * Math.min(values.base, values["base-control"]),
      });
    }
  c.status.microSummary = cells;
  if (!cells.every((cell) => cell.promising))
    c.status.stopReason = "Micro continuation gate failed; remaining cohorts unqualified";
  else if (!(await c.builds()))
    c.status.stopReason = "Repeated build increase; whole-app dev remains unqualified";
  else await c.dev();
  c.status.state = "COMPLETE_REVIEW_REQUIRED";
} catch (error: unknown) {
  c.status.state = "FAILED_PARTIAL";
  c.status.error = error instanceof Error ? error.message : String(error);
  process.exitCode = error instanceof Interrupted ? error.exitCode : 1;
  console.error(error);
} finally {
  try {
    await runtime.close();
    c.install("base");
    c.status.allOwnChildrenExited = true;
    verifyInstalled(p, true);
    verifyHarness(p, path.dirname(scripts));
  } finally {
    c.save();
  }
}
