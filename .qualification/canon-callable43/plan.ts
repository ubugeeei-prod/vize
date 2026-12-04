import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const driver = path.dirname(fileURLToPath(import.meta.url));
export const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const identity = (file: string) => {
  assert(fs.lstatSync(file).isFile(), "regular file required");
  const digest = createHash("sha256"),
    fd = fs.openSync(file, "r"),
    buffer = Buffer.alloc(65536);
  let bytes = 0;
  try {
    for (;;) {
      const n = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (!n) break;
      digest.update(buffer.subarray(0, n));
      bytes += n;
    }
  } finally {
    fs.closeSync(fd);
  }
  return { bytes, sha256: digest.digest("hex") };
};
export const save = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
};
export const text = (file: string) => {
  assert(fs.statSync(file).size <= 64 * 1024 * 1024, "post-exit input bound exceeded");
  return new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(file));
};
export const json = (file: string): unknown => JSON.parse(text(file));
export interface Image {
  path: string;
  sha256: string;
  bytes?: number;
}
export interface Owner {
  id: string;
  cohort: string;
  binary: string;
  filter: string;
  source: string;
  sourceSha256: string;
}
export interface Spec {
  id: string;
  package: string;
  target: string;
  kind: string;
  test: boolean;
  source: string;
}
export interface Binary {
  binary: string;
  artifact: unknown;
  identity: ReturnType<typeof identity>;
}
export interface Cohort {
  id: string;
  expectedOwners: number;
  expectedOutputs: number;
  build: { label: string; argv: string[] };
  binaries: Spec[];
  owners: Owner[];
  outputs: (Image & { owner: string; kind: string })[];
  normal: { nodeArgv: string[] | null; allowedCompletedFailureStatus: number };
}
export interface Plan {
  reviewed: boolean;
  executionAllowed: boolean;
  productSource: { sha: string; tree: string };
  donor: { sha: string; files: Image[] };
  controls: {
    productArgv: string[];
    donorControls: string[];
    linuxCollectorControls: string[];
    expectedCurrentProductSourceTests: number;
  };
  cohorts: Cohort[];
  sourceCustody: {
    allTrackedLockPaths: string[];
    buildConfigPaths: string[];
    authorityImages: Image[];
    runtimeInputPins: Image[];
    allOwnerSources: Image[];
    formalOutputs: Image[];
    formalCompanions: Image[];
  };
  sdkSeparatePlan: {
    reviewed: boolean;
    executionAllowed: boolean;
    source: string;
    build: { label: string; argv: string[] };
    target: { package: string; name: string; kind: string; test: boolean; source: string };
    owners: { filter: string; source: string; sourceSha256: string }[];
    constantProducers: string[];
    compiledConstants: string[];
  };
}
export const binding = JSON.parse(fs.readFileSync(path.join(driver, "binding.json"), "utf8")) as {
  planSha256: string;
  workflowRef: string;
};
export function loadPlan(): Plan {
  const prepared = fs.readFileSync(path.join(driver, "prepared-plan.json"));
  assert.equal(hash(prepared), "9ad9c22499fc1811b0f9882e4081160f3667ef9d7eddecbe584e15f8c2b5c0a9");
  assert.equal(
    hash(fs.readFileSync(path.join(driver, "protocol.md"))),
    "d23d4cf21a104b64dc2f22edd1ad7eb62bcc2aec808a280c879bcee52821c10b",
  );
  const bytes = fs.readFileSync(path.join(driver, "plan.json"));
  assert.equal(hash(bytes), binding.planSha256, "closed plan bytes changed");
  const p = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as Plan;
  const normalized = structuredClone(p);
  normalized.reviewed = false;
  normalized.executionAllowed = false;
  normalized.sdkSeparatePlan.reviewed = false;
  normalized.sdkSeparatePlan.executionAllowed = false;
  assert.deepEqual(
    normalized,
    JSON.parse(prepared.toString("utf8")),
    "approval-only child may change the four admission bits and derived binding hash only",
  );
  assert.equal(p.productSource.sha, "a79f535af576ba015e57214bfc19e742ed2b2e45");
  assert.equal(p.productSource.tree, "25601641837f62c5aae7b0b103e128c2c2a875c7");
  assert.deepEqual(
    p.cohorts.map((c) => [c.id, c.owners.length, c.outputs.length]),
    [
      ["typechecker", 33, 39],
      ["language-server", 1, 3],
      ["ecosystem-products", 1, 1],
    ],
  );
  assert.equal(p.sdkSeparatePlan.owners.length, 7);
  assert.equal(p.sourceCustody.allTrackedLockPaths.length, 17);
  assert.equal(p.sourceCustody.runtimeInputPins.length, 24);
  for (const file of p.donor.files) {
    const local = path.join(driver, "..", "canon-fixed-native", path.basename(file.path));
    assert.equal(identity(local).sha256, file.sha256, "immutable cb0 donor bytes changed");
  }
  return p;
}
export function executionAdmission(p: Plan) {
  assert(
    p.reviewed === true && p.executionAllowed === true,
    "SOURCE_ONLY_REFUSE_EXECUTION: whole-caller peer and root GO required",
  );
  assert.equal(process.env.GITHUB_REPOSITORY, "ubugeeei-prod/vize");
  assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(process.env.GITHUB_WORKFLOW_REF, binding.workflowRef);
  assert.equal(
    binding.workflowRef,
    "ubugeeei-prod/vize/.github/workflows/check.yml@refs/heads/ci/canon-callable-props-observation-20261204",
  );
  assert.match(process.env.GITHUB_SHA ?? "", /^[a-f0-9]{40}$/);
  assert.equal(process.env.GITHUB_SHA, process.env.GITHUB_WORKFLOW_SHA);
  assert.equal(
    fs.readFileSync(path.join(driver, "staged-driver.sha"), "utf8"),
    process.env.GITHUB_SHA + "\n",
  );
  const staged = json(path.join(driver, "staged-files.json")) as Record<
    string,
    ReturnType<typeof identity>
  >;
  for (const [file, expected] of Object.entries(staged)) {
    assert(!path.isAbsolute(file) && !file.split(path.sep).includes(".."));
    assert.deepEqual(identity(path.join(driver, "..", file)), expected, "staged Git image changed");
  }
  for (const key of ["GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"])
    assert.match(process.env[key] ?? "", /^[1-9][0-9]*$/);
  assert.equal(process.version, "v24.14.0");
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
}
