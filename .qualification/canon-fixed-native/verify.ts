import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { object, json, plan, selected, text } from "./inventory.ts";

const [mode, evidence] = process.argv.slice(2);
assert(evidence && path.isAbsolute(evidence));
const root = fs.realpathSync(process.cwd());
assert.equal(process.env.GITHUB_REPOSITORY, "ubugeeei-prod/vize");
assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
assert.equal(
  process.env.GITHUB_WORKFLOW_REF,
  "ubugeeei-prod/vize/.github/workflows/check.yml@refs/heads/ci/canon-callable-props-native-sixteen-position-20261204",
);
assert.match(process.env.GITHUB_WORKFLOW_SHA ?? "", /^[a-f0-9]{40}$/);
assert.equal(process.env.GITHUB_SHA, process.env.GITHUB_WORKFLOW_SHA);
for (const key of ["GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"])
  assert.match(process.env[key] ?? "", /^[1-9][0-9]*$/);
const p = plan(json(new URL("./plan.json", import.meta.url).pathname));
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const hash = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const save = (name: string, value: unknown) =>
  fs.writeFileSync(path.join(evidence, name), JSON.stringify(value, null, 2) + "\n");
assert.equal(git("rev-parse", "HEAD"), p.source.sha);
assert.equal(git("rev-parse", "HEAD^{tree}"), p.source.tree);
assert.equal(git("status", "--porcelain", "--untracked-files=no"), "");
assert.equal(process.env.VIZE_TEST_REQUIRE_TSGO, "1");
assert.equal(Object.hasOwn(process.env, "VIZE_TEST_DISABLE_TSGO"), false);
assert.equal(process.env.INSTA_UPDATE, "new");
assert.equal(process.env.INSTA_FORCE_PASS, "0");
assert(
  !Object.keys(process.env).some((key) => /^CARGO_PROFILE_(?:CI|DEV|TEST)_/.test(key)),
  "normal profile required",
);
assert.equal(process.version, "v24.14.0");
assert.equal(process.platform, "linux");
assert.equal(process.arch, "x64");
const corsa = path.join(root, "node_modules/@typescript/typescript-linux-x64/lib/tsc");
assert.equal(process.env.CORSA_PATH, corsa);
assert(fs.statSync(corsa).isFile() && (fs.statSync(corsa).mode & 0o111) !== 0);
const corsaHeader = Buffer.alloc(4),
  corsaFd = fs.openSync(corsa, "r");
try {
  assert.equal(fs.readSync(corsaFd, corsaHeader, 0, 4, 0), 4);
} finally {
  fs.closeSync(corsaFd);
}
assert.deepEqual(
  corsaHeader,
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
  "normal native Corsa ELF required",
);
const vuePackage = createRequire(path.join(root, "tests/package.json")).resolve("vue/package.json");
const vue = object(json(vuePackage));
assert.equal(vue.name, "vue");
assert(typeof vue.version === "string" && typeof vue.types === "string");
assert.equal(vue.version, "3.6.0-beta.10");
const corsaPackage = object(
  json(path.join(root, "node_modules/@typescript/typescript-linux-x64/package.json")),
);
assert.equal(corsaPackage.name, "@typescript/typescript-linux-x64");
assert.equal(corsaPackage.version, "7.0.2");
const version = (name: string) =>
  fs.existsSync(path.join(evidence, `${name}.stdout`))
    ? text(path.join(evidence, `${name}.stdout`)).trim()
    : null;
const identity = {
  source: p.source,
  run: process.env.GITHUB_RUN_ID,
  attempt: process.env.GITHUB_RUN_ATTEMPT,
  workflowRef: process.env.GITHUB_WORKFLOW_REF,
  workflowSha: process.env.GITHUB_WORKFLOW_SHA,
  node: process.version,
  corsa: { path: fs.realpathSync(corsa), sha256: hash(corsa) },
  vue: {
    path: fs.realpathSync(vuePackage),
    version: vue.version,
    packageSha256: hash(vuePackage),
    typesSha256: hash(path.resolve(path.dirname(vuePackage), vue.types)),
  },
  versions: {
    rustc: version("rustc"),
    cargo: version("cargo"),
    nextest: version("nextest"),
    corsa: version("corsa"),
  },
  runtime: Object.fromEntries(
    [
      "VIZE_TEST_REQUIRE_TSGO",
      "VIZE_TEST_DISABLE_TSGO",
      "CORSA_PATH",
      "INSTA_UPDATE",
      "INSTA_FORCE_PASS",
      "RUSTFLAGS",
      "CARGO_ENCODED_RUSTFLAGS",
      "CARGO_TARGET_DIR",
      "CARGO_BUILD_JOBS",
      "RUST_TEST_THREADS",
    ].map((key) => [key, process.env[key] ?? null]),
  ),
  locks: Object.fromEntries(
    [
      ...new Set([
        ...git(
          "ls-files",
          "--",
          "Cargo.lock",
          ":(glob)**/Cargo.lock",
          "pnpm-lock.yaml",
          ":(glob)**/pnpm-lock.yaml",
          "pnpm-workspace.yaml",
          ":(glob)**/pnpm-workspace.yaml",
        ).split("\n"),
        "rust-toolchain.toml",
        ".cargo/config.toml",
        ".config/nextest.toml",
      ]),
    ].map((file) => [file, hash(file)]),
  ),
};
const binaryRows = (rows: ReturnType<typeof selected>) => {
  const hashes = new Map(
    [...new Set(rows.map((row) => row.binary))].map((file) => [file, hash(file)]),
  );
  return rows.map((row) => ({ ...row, sha256: hashes.get(row.binary) }));
};
if (mode === "admission") save("source-admission.json", identity);
else if (mode === "before") {
  const admission = object(json(path.join(evidence, "source-admission.json")));
  assert.deepEqual({ ...identity, versions: null }, { ...admission, versions: null });
  assert.match(identity.versions.rustc ?? "", /^rustc 1\.100\.0 /);
  assert.match(identity.versions.cargo ?? "", /^cargo 1\.100\.0 /);
  assert.match(identity.versions.nextest ?? "", /^cargo-nextest 0\.9\.146(?: |$)/);
  assert.equal(identity.versions.corsa, "Version 7.0.2");
  save("source-before.json", identity);
} else if (mode === "inventory") {
  const rows = selected(json(path.join(evidence, "inventory.stdout")), p, root);
  save("selected.json", binaryRows(rows));
} else if (mode === "after") {
  save("source-after.json", identity);
  assert.deepEqual(identity, json(path.join(evidence, "source-before.json")));
  if (fs.existsSync(path.join(evidence, "selected.json"))) {
    const rows = selected(json(path.join(evidence, "inventory.stdout")), p, root);
    assert.deepEqual(binaryRows(rows), json(path.join(evidence, "selected.json")));
    save("binary-custody.json", { observed: true, unchanged: true, binaries: binaryRows(rows) });
  } else
    save("binary-custody.json", { observed: false, reason: "build or inventory did not finish" });
} else if (mode === "assessment") {
  assert.deepEqual(identity, json(path.join(evidence, "source-before.json")));
  assert.deepEqual(identity, json(path.join(evidence, "source-after.json")));
  const rows = selected(json(path.join(evidence, "inventory.stdout")), p, root);
  assert.deepEqual(binaryRows(rows), json(path.join(evidence, "selected.json")));
  for (let i = 0; i < rows.length; i++) {
    assert.equal(fs.readFileSync(path.join(evidence, `case-${i}.status`), "utf8"), "0\n");
    const stdout = new TextDecoder("utf-8", { fatal: true }).decode(
      fs.readFileSync(path.join(evidence, `case-${i}.stdout`)),
    );
    assert(stdout.includes(`test ${rows[i]!.name} ... ok`));
    assert.match(stdout, /test result: ok\. 1 passed; 0 failed; 0 ignored;/);
  }
  save("result.json", {
    state: "unqualified",
    scope: "fixed sixteen real-Corsa consumers only",
    allFixedCasesPassed: true,
    snapshotCredit: false,
    performanceCredit: false,
    nativeAdoptionCredit: false,
    source: p.source,
    cases: rows,
  });
} else throw new Error("unknown fixed driver phase");
