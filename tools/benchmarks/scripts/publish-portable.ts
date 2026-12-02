/** Import portable release measurements together with their exact npm lock. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { PortableSnapshot } from "./benchmark-types.ts";
import { format } from "oxfmt";
import { createSurface } from "./compare-tools-report.mjs";
import { assertViteDevRun, VITE_DEV_STEPS } from "./compare-tools-vite-dev.ts";

export function validatePortable(
  data: PortableSnapshot,
  lockBytes: Uint8Array | string,
): PortableSnapshot {
  assert.equal(data.schemaVersion, 1);
  assert.equal(data.kind, "portable-public-release");
  assert.match(data.release, /^\d+\.\d+\.\d+$/);
  assert.ok(Number.isFinite(Date.parse(data.generatedAt)));
  assert.match(data.commit.sha, /^[a-f0-9]{40}$/);
  assert.match(
    data.commit.runUrl,
    /^https:\/\/github.com\/ubugeeei-prod\/vize\/actions\/runs\/\d+$/,
  );
  assert.ok(["linux", "darwin", "win32"].includes(data.runner.platform));
  assert.ok(Number.isInteger(data.settings.runs) && data.settings.runs >= 3);
  assert.equal(data.settings.warmups, 1);
  assert.ok(Number.isInteger(data.settings.components) && data.settings.components > 0);
  assert.equal(createHash("sha256").update(lockBytes).digest("hex"), data.packageLockSha256);
  const lock = JSON.parse(
    typeof lockBytes === "string" ? lockBytes : Buffer.from(lockBytes).toString("utf8"),
  ) as { packages: Record<string, { version?: string; dependencies?: Record<string, string> }> };
  for (const [name, version] of Object.entries(data.versions)) {
    assert.equal(lock.packages[`node_modules/${name}`].version, version);
  }
  for (const name of ["@vizejs/native", "@vizejs/vite-plugin"]) {
    assert.equal(data.versions[name], data.release);
    assert.equal(lock.packages[""].dependencies?.[name], data.release);
  }
  const ids = ["compile", "build", ...VITE_DEV_STEPS.map((step) => step.id)];
  assert.deepEqual(
    data.surfaces.map((surface) => surface.id),
    ids,
  );
  for (const surface of data.surfaces) {
    assert.equal(surface.files, data.settings.components);
    assert.deepEqual(
      surface.variants.map((variant) => variant.id),
      ["vite-plugin-vue", "vize-vite-plugin"],
    );
    for (const variant of surface.variants) {
      assert.equal(variant.runs.length, data.settings.runs);
      assert.ok(
        variant.runs.every(
          (ms) => Number.isFinite(ms) && (ms > 0 || (ms === 0 && surface.id.endsWith("-hook"))),
        ),
      );
      const sorted = [...variant.runs].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
      assert.equal(variant.medianMs, Number(median.toFixed(3)));
    }
  }
  for (const [id, runs] of Object.entries(data.devRuns)) {
    assert.equal(runs.length, data.settings.runs);
    for (const run of runs) {
      assertViteDevRun(run, id);
      assert.equal(run.typeEdit.outputs, data.settings.components);
      if (id === "vize-vite-plugin") assert.match(run.firstLoad.componentUrl ?? "", /\?vue&vize/);
    }
  }
  return { ...data, surfaces: data.surfaces.map(createSurface) };
}

export async function publishPortable(input: string): Promise<void> {
  const lock = readFileSync(`${input}.package-lock.json`);
  const data = validatePortable(JSON.parse(readFileSync(input, "utf8")), lock);
  const base = fileURLToPath(
    new URL(`../results/portable-public-${data.runner.platform}`, import.meta.url),
  );
  const formatted = await format(`${base}.json`, `${JSON.stringify(data, null, 2)}\n`);
  if (formatted.errors.length)
    throw new Error(`portable JSON formatting: ${JSON.stringify(formatted.errors)}`);
  writeFileSync(`${base}.json`, formatted.code);
  mkdirSync(base, { recursive: true });
  writeFileSync(`${base}/package-lock.json`, lock);
  console.log(`Imported public ${data.release} measurements for ${data.runner.platform}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const input of process.argv.slice(2)) await publishPortable(resolve(input));
}
