/** Local inspection fixtures only; these commits are not future legal source pins. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, env, object, parsePlan, readJson, sha } from "./protocol.ts";
import { installSdkProvider, readSdkSnapshot } from "./sdk-provider.ts";
import { loadTs6 } from "./sdk-resolution.ts";
import type { SdkSnapshot } from "./sdk-provider.ts";
export const plan = parsePlan(fs.readFileSync(path.join(ROOT, "plan.json"), "utf8"));
export const inspections = {
  baseline: readSdkSnapshot(env("SDK_INSPECTION_REPO"), "c773ec34518e1eb325a48efa28cb49c8394ec1e9"),
  layout: readSdkSnapshot(env("SDK_INSPECTION_REPO"), "96194012417258e162b4c0b87bb4ee578cd02064"),
};
export const ts = loadTs6(
  path.join(ROOT, "node_modules/typescript/package.json"),
  plan.typescriptOracle.packageJsonSha256,
);
export const vue = fs.realpathSync(env("VUE_PACKAGE_ROOT"));
assert.equal(
  sha(fs.readFileSync(path.join(vue, "package.json"))),
  plan.runtime.vuePackageJsonSha256,
);
assert.equal(object(readJson(path.join(vue, "package.json"))).version, "3.6.0-beta.10");
export function context(snapshot: SdkSnapshot): {
  root: string;
  project: string;
  provider: string;
  cache: string;
  cleanup: () => void;
} {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sdk-inspection-control-")),
    project = path.join(root, "project");
  fs.cpSync(path.join(ROOT, "inputs/sdk-prop-checker-consumer"), project, { recursive: true });
  fs.mkdirSync(path.join(project, "node_modules"));
  fs.symlinkSync(vue, path.join(project, "node_modules/vue"), "dir");
  const provider = installSdkProvider(project, snapshot),
    cache = path.join(root, "cache");
  fs.mkdirSync(cache);
  return {
    root,
    project,
    provider,
    cache,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}
