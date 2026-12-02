/** Unmerged safe campaign boundaries; no timing or source rewriting. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { readSourceBindings } from "./functional-props/source-bindings.ts";
import { effectiveCargoConfigs } from "./functional-props/build-environment.ts";
import { object, parseJson, string } from "./functional-props/protocol.ts";
const base = "609a688ae09c01a52a3c2ffa22c2acef742691d1";
const env = (key: string): string => {
  const value = process.env[key];
  assert.ok(value, key);
  return value;
};
const hash = (value: string | Uint8Array): string =>
  createHash("sha256").update(value).digest("hex");
const write = (file: string, value: unknown): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
};
const git = (...args: string[]): string =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 27 }).trim();
const locks = [
  "Cargo.lock",
  "crates/vize_incremental/providers/graph/Cargo.lock",
  "editors/zed/Cargo.lock",
  "tests/formal/creusot/Cargo.lock",
];
const mode = process.argv[2];
if (mode === "bindings") {
  const binding = readSourceBindings();
  assert.equal(binding.sources.base, base);
  assert.equal(binding.sources.head, env("EXPECTED_SOURCE"));
  assert.equal(env("N8N_SOURCE"), "2a867084e78146f1a654f83def93e5913a97fbdd");
  write(path.join(env("EVIDENCE"), "admission.json"), {
    bindingSha256: binding.sha256,
    base,
    canon: binding.sources.head,
    n8n: env("N8N_SOURCE"),
    driver: process.env.GITHUB_SHA,
    authority: binding.authority,
    qualification: false,
  });
} else if (mode === "source") {
  assert.equal(git("rev-parse", "HEAD"), env("EXPECTED_SOURCE"));
  assert.equal(git("rev-parse", "HEAD^"), base);
  assert.equal(git("status", "--porcelain", "--untracked-files=no"), "");
  const rows = locks.map((file) => {
    const expected = execFileSync("git", ["show", `${base}:${file}`]);
    const actual = fs.readFileSync(file);
    assert.deepEqual(actual, expected);
    return {
      path: file,
      gitBlob: git("rev-parse", `HEAD:${file}`),
      sha256: hash(actual),
      bytes: actual.length,
    };
  });
  fs.mkdirSync(env("EVIDENCE"), { recursive: true });
  fs.writeFileSync(path.join(env("EVIDENCE"), "source.txt"), env("EXPECTED_SOURCE") + "\n");
  write(path.join(env("EVIDENCE"), "source-receipt.json"), {
    source: git("rev-parse", "HEAD"),
    parent: base,
    tree: git("rev-parse", "HEAD^{tree}"),
    driver: process.env.GITHUB_SHA,
    locks: rows,
  });
} else if (mode === "snapshots") {
  const rows: string[] = [];
  for (const root of ["crates/vize_canon", "crates/vize_maestro"]) {
    if (!fs.existsSync(root)) continue;
    for (const file of fs.readdirSync(root, { recursive: true })) {
      if (typeof file !== "string") throw new Error("snapshot path must be text");
      if (!file.endsWith(".snap.new")) continue;
      const source = path.join(root, file);
      const target = path.join(env("EVIDENCE"), "snapshot-new", source);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(source, target);
      rows.push(source);
    }
  }
  write(path.join(env("EVIDENCE"), "snapshot-inventory.json"), {
    source: git("rev-parse", "HEAD"),
    update: process.env.INSTA_UPDATE,
    forcePass: process.env.INSTA_FORCE_PASS,
    files: rows,
  });
  assert.deepEqual(rows, [], "unaccepted actual snapshot outputs remain");
} else if (mode === "tooling") {
  const root = env("DRIVER_ROOT");
  const request = createRequire(path.join(root, "tests/package.json"));
  const compiler = request.resolve("typescript/package.json");
  const nodeTypes = createRequire(path.join(root, "package.json")).resolve(
    "@types/node/package.json",
  );
  const pkg = object(parseJson(fs.readFileSync(compiler, "utf8")));
  assert.equal(string(pkg.version), "6.0.3");
  const modules = path.join(root, ".qualification/functional-props/node_modules");
  fs.mkdirSync(path.join(modules, "@types"), { recursive: true });
  for (const [name, target] of [
    ["typescript", path.dirname(compiler)],
    ["@types/node", path.dirname(nodeTypes)],
  ]) {
    const file = path.join(modules, name!);
    assert.ok(!fs.existsSync(file));
    fs.symlinkSync(target!, file, "dir");
  }
  const runtime = createRequire(path.join(root, "package.json")).resolve(
    "@typescript/typescript-linux-x64/package.json",
  );
  const provider = path.join(root, ".qualification/functional-props/provider-bytes");
  fs.mkdirSync(provider, { recursive: true });
  for (const [name, target] of [
    ["package.json", runtime],
    ["tsc-linux-x64", path.join(path.dirname(runtime), "lib/tsc")],
  ]) {
    const file = path.join(provider, name!);
    assert.ok(!fs.existsSync(file));
    fs.symlinkSync(fs.realpathSync(target!), file);
  }
  fs.appendFileSync(
    env("GITHUB_ENV"),
    `TS6_PACKAGE_JSON=${fs.realpathSync(compiler)}\nVUE_PACKAGE_ROOT=${fs.realpathSync(path.dirname(request.resolve("vue/package.json")))}\n`,
  );
  write(path.join(env("EVIDENCE"), "tooling-providers.json"), {
    typescript: {
      file: fs.realpathSync(compiler),
      sha256: hash(fs.readFileSync(compiler)),
      version: pkg.version,
    },
    nodeTypes: { file: fs.realpathSync(nodeTypes), sha256: hash(fs.readFileSync(nodeTypes)) },
  });
} else if (mode === "config") {
  const pair = env("SOURCE_PAIR_ROOT"),
    driver = env("DRIVER_ROOT");
  const expected = execFileSync("git", ["show", `${base}:.cargo/config.toml`], { cwd: driver });
  const configs = effectiveCargoConfigs(
    [path.join(pair, "base"), path.join(pair, "head")],
    env("HOME"),
    process.env.CARGO_HOME,
  );
  const admitted = new Set(
    [
      path.join(pair, "base/.cargo/config.toml"),
      path.join(pair, "head/.cargo/config.toml"),
      path.join(driver, ".cargo/config.toml"),
    ].map((file) => path.resolve(file)),
  );
  write(path.join(env("EVIDENCE"), "observed-build-configs.json"), {
    configs,
    authority: `exact source blob ${base}:.cargo/config.toml`,
    expectedSha256: hash(expected),
    qualification: false,
  });
  for (const config of configs) {
    assert.ok(admitted.has(config.path), `unknown effective Cargo configuration: ${config.path}`);
    assert.deepEqual(fs.readFileSync(config.path), expected);
  }
  write(env("BUILD_CONFIG_POLICY"), {
    schema: 1,
    reviewed: true,
    authority: `reviewed exact source configuration template ${base}:.cargo/config.toml; unknown host config is rejected`,
    sources: { base: env("BASE_SHA"), head: env("HEAD_SHA") },
    configs,
  });
  fs.appendFileSync(
    env("GITHUB_ENV"),
    `BUILD_CONFIG_POLICY_SHA256=${hash(fs.readFileSync(env("BUILD_CONFIG_POLICY")))}\n`,
  );
} else if (mode === "preflight-result") {
  const root = env("PREFLIGHT_OUTPUT");
  const status = JSON.parse(fs.readFileSync(path.join(root, "preflight-status.json"), "utf8")) as {
    qualification: boolean;
    observations: number;
    timedSamples: number;
  };
  assert.equal(status.qualification, false);
  assert.equal(status.observations, 144);
  assert.equal(status.timedSamples, 0);
  const files = fs
    .readdirSync(path.join(root, "raw"), { recursive: true })
    .filter((file) => typeof file === "string" && file.endsWith("invocation.json"));
  assert.equal(files.length, 144);
  const identities = new Set<string>();
  let sdk = 0,
    noSdk = 0;
  for (const relative of files) {
    assert.equal(typeof relative, "string");
    const row = JSON.parse(
      fs.readFileSync(path.join(root, "raw", String(relative)), "utf8"),
    ) as Record<string, unknown>;
    assert.equal(row.campaignMode, "preflight");
    assert.equal(row.phase, "prime");
    assert.equal(row.comparison, "ab");
    assert.ok(row.role === "base" || row.role === "head");
    assert.ok(row.index === 0 || row.index === 1);
    assert.ok(row.sdkIsolationAfter);
    const key = [row.lane, row.cacheMode, row.case, row.role, row.index].join("|");
    assert.ok(!identities.has(key));
    identities.add(key);
    const packet = path.join(
      root,
      "raw",
      String(relative).replace(/invocation\.json$/u, "full-packet.json"),
    );
    assert.ok(fs.existsSync(packet));
    if (row.case === "sdk-prop-checker-consumer") {
      assert.ok(row.sdkEvidenceAfter);
      sdk++;
    } else {
      assert.ok(row.noSdkDependencies);
      noSdk++;
    }
  }
  assert.equal(sdk, 16);
  assert.equal(noSdk, 128);
  write(path.join(root, "positive-closure.json"), {
    observations: 144,
    sdkPhysicalDependencyObservations: 16,
    noSdkObservations: 128,
    timedSamples: 0,
    performanceQualified: false,
    oracleLockCreated: false,
  });
} else if (mode === "reference") {
  const file = path.join(process.cwd(), "npm/linter/oxlint/scripts/n8n-reference-source.mjs");
  const imported: unknown = await import(pathToFileURL(file).href);
  assert.ok(imported && typeof imported === "object");
  const module = imported as {
    prepareReferenceSource: (output: string) => Promise<unknown>;
    referenceSource: unknown;
  };
  assert.equal(typeof module.prepareReferenceSource, "function");
  const referenceOutput = path.join(env("EVIDENCE"), "reference");
  fs.mkdirSync(referenceOutput, { recursive: true });
  const raw = await module.prepareReferenceSource(referenceOutput);
  assert.ok(raw && typeof raw === "object");
  const result = raw as {
    source: unknown;
    physicalSource: unknown[];
    bundles: unknown[];
    plugin: string;
    wrapper: string;
    build: unknown;
  };
  assert.deepEqual(result.source, module.referenceSource);
  assert.equal(result.physicalSource.length, 89);
  assert.equal(result.bundles.length, 5);
  assert.ok(fs.existsSync(result.plugin) && fs.existsSync(result.wrapper));
  write(path.join(env("EVIDENCE"), "reference-proof.json"), {
    kind: "source-and-reference-package-build-only",
    source: git("rev-parse", "HEAD"),
    driver: process.env.GITHUB_SHA,
    reference: result.source,
    sourceFileCount: 89,
    bundleCount: 5,
    build: result.build,
    nativeAccepted: 0,
    n8nDiagnosticsQualified: false,
  });
} else throw new Error(`unknown driver mode: ${mode}`);
