/** Actual public Linux CLI pairs, after same-job wait4 observer qualification. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sourcePerfEnvironment } from "./source-operation-perf-evidence.ts";

const out = join(process.env.RUNNER_TEMP!, "public-cli-paired");
const controls = join(process.env.RUNNER_TEMP!, "command-rusage-controls");
const observer = join(controls, "command-rusage");
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const sha = (file: string) => hash(readFileSync(file));
const json = (name: string, value: unknown) =>
  writeFileSync(join(out, name), JSON.stringify(value, null, 2) + "\n");
const repo = "ubugeeei-prod/vize";
const env: NodeJS.ProcessEnv = {
  ...process.env,
  LC_ALL: "C",
  NO_COLOR: "1",
  RAYON_NUM_THREADS: "1",
  GOMAXPROCS: "1",
};
for (const key of Object.keys(env))
  if (
    /^(?:VIZE_|TSGO_|TSRS_|XRAY_)/u.test(key) ||
    [
      "CORSA_PATH",
      "NODE_PATH",
      "NODE_OPTIONS",
      "LD_PRELOAD",
      "LD_LIBRARY_PATH",
      "GH_TOKEN",
      "GITHUB_TOKEN",
    ].includes(key)
  )
    delete env[key];

function execute(program: string, args: string[], cwd = out) {
  const result = spawnSync(program, args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: 120000,
    maxBuffer: 64 * 1024 * 1024,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
async function api(path: string) {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json" };
  if (process.env.GH_TOKEN) headers.Authorization = `Bearer ${process.env.GH_TOKEN}`;
  const response = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
    headers,
    signal: AbortSignal.timeout(60000),
  });
  assert.equal(response.status, 200, `${path}: ${response.status}`);
  return response.json();
}
async function published(side: string) {
  const version = process.env[`${side.toUpperCase()}_RELEASE_VERSION`]!;
  const source = process.env[`${side.toUpperCase()}_RELEASE_SOURCE`]!;
  assert.match(version, /^\d+\.\d+\.\d+$/u);
  assert.match(source, /^[0-9a-f]{40}$/u);
  const release = await api(`releases/tags/v${version}`);
  assert.equal(release.draft, false);
  assert.equal(release.prerelease, false);
  const tag = await api(`commits/v${version}`);
  assert.equal(tag.parents.length, 1);
  assert.equal(tag.parents[0].sha, source);
  const asset = release.assets.find(
    (row: { name: string }) => row.name === "vize-x86_64-unknown-linux-gnu.tar.gz",
  );
  assert.ok(asset);
  assert.match(asset.digest, /^sha256:[0-9a-f]{64}$/u);
  const directory = join(out, side);
  mkdirSync(directory);
  const url = new URL(asset.browser_download_url);
  assert.equal(url.origin, "https://github.com");
  assert.ok(url.pathname.startsWith(`/${repo}/releases/download/v${version}/`));
  // Release downloads are public; never forward the API credential to a blob host.
  const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
  assert.equal(response.status, 200);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.length, asset.size);
  assert.equal(`sha256:${hash(bytes)}`, asset.digest);
  const archive = join(directory, "release.tar.gz");
  writeFileSync(archive, bytes);
  const entries = execute("tar", ["-tzf", archive]).trim().split("\n");
  assert.deepEqual(
    entries.map((name) => name.replace(/^\.\//u, "")),
    ["vize"],
  );
  execute("tar", ["-xzf", archive, "-C", directory]);
  const binary = join(directory, "vize");
  chmodSync(binary, 0o555);
  const image = readFileSync(binary);
  assert.deepEqual(image.subarray(0, 6), Buffer.from([127, 69, 76, 70, 2, 1]));
  assert.equal(image.readUInt16LE(18), 62, "x86_64 ELF required");
  const versionText = execute(binary, ["--version"]).trim();
  assert.equal(versionText, `vize ${version}`);
  const identity = {
    side,
    version,
    source,
    tag: tag.sha,
    versionText,
    asset,
    binary,
    binaryBytes: image.length,
    binarySHA256: hash(image),
    archiveSHA256: hash(bytes),
  };
  json(`${side}-release.json`, { identity, release, tag });
  return identity;
}

const template = `<script setup lang="ts">\nconst props = defineProps<{ name: string; count: number }>();\nconst emit = defineEmits<{ change: [value: number] }>();\nconst doubled = props.count * 2;\n</script>\n<template><button type="button" class="profile-button" @click="emit('change', props.count)">{{ props.name.toUpperCase() }} {{ doubled }}</button></template>\n`;
const shapes = [
  ["plain", ".profile-button { color: red; }"],
  ["unicode", ".雪😀::before{content:'café';color:red}"],
  ["media", "@media(min-width:20px){.profile-button{color:red}}"],
  [
    "keyframes",
    "@keyframes pulse{from{opacity:0}to{opacity:1}}.profile-button{animation:pulse 1s;animation-name:pulse}",
  ],
  [
    "vendor",
    "@-WEBKIT-KEYFRAMES bounce{from{top:0}to{top:2px}}.profile-button{-webkit-animation:bounce 1s}",
  ],
  [
    "quoted",
    "/* @keyframes fake{} */.profile-button{content:'@keyframes quote{}';animation-name:none}",
  ],
  [
    "large",
    Array.from({ length: 128 }, (_, n) => `.button-${n}:hover{color:red;padding:2px}\n`).join(""),
  ],
];
const cases = [
  ...shapes.map(([shape, css]) => ({ id: `build-${shape}`, operation: "build", css })),
  ...["lint", "fmt"].map((operation) => ({ id: operation, operation, css: shapes[0][1] })),
];

async function prepare() {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.ok(!existsSync(out));
  mkdirSync(out);
  copyFileSync(fileURLToPath(import.meta.url), join(out, "driver.ts"));
  const qualified = JSON.parse(readFileSync(join(controls, "qualified.json"), "utf8"));
  assert.equal(qualified.qualified, true);
  assert.equal(qualified.controls, 17);
  assert.equal(sha(observer), qualified.observerSHA256);
  const builds = { base: await published("base"), head: await published("head") };
  const comparison = await api(`compare/${builds.base.source}...${builds.head.source}`);
  assert.ok(comparison.files.length < 300, "complete source comparison required");
  const production = comparison.files.filter(
    (row: { filename: string }) =>
      /^(?:crates|davinci|npm|upstream)\//u.test(row.filename) ||
      /^(?:Cargo\.(?:toml|lock)|\.cargo\/)/u.test(row.filename),
  );
  assert.deepEqual(production.map((row: { filename: string }) => row.filename).sort(), [
    "crates/vize_atelier_sfc/src/style/keyframes.rs",
    "crates/vize_atelier_sfc/src/style/keyframes/tests.rs",
  ]);
  json("source-comparison.json", comparison);
  json("identity.json", {
    builds,
    observer: qualified,
    observerBinarySHA256: sha(observer),
    driverSHA256: sha(fileURLToPath(import.meta.url)),
    run: process.env.GITHUB_RUN_ID,
    driver: process.env.GITHUB_SHA,
  });
  for (const row of cases)
    json(`input-${row.id}.json`, { source: `${template}<style scoped>${row.css}</style>\n` });
}
function measure() {
  const identity = JSON.parse(readFileSync(join(out, "identity.json"), "utf8"));
  assert.equal(sha(observer), identity.observerBinarySHA256);
  assert.equal(
    sourcePerfEnvironment().fingerprint,
    identity.observer.environment.fingerprint,
    "same-job calibrated CPU/kernel/affinity required",
  );
  const work = join(out, "work");
  mkdirSync(work);
  const fixture = join(work, "ProfileCard.vue");
  const output = join(work, "output");
  type Usage = {
    exitCode: number;
    signal: number;
    wallNs: number;
    userCpuUs: number;
    systemCpuUs: number;
    maxRssKiB: number;
  };
  type Sample = Usage & {
    case: string;
    side: string;
    pair: number;
    cpuUs: number;
    packet: unknown;
  };
  const samples: Sample[] = [];
  const warmups: Sample[] = [];
  for (const row of cases) {
    const source = `${template}<style scoped>${row.css}</style>\n`;
    const args =
      row.operation === "build"
        ? ["build", "--no-config", "--threads", "1", "--output", output, fixture]
        : row.operation === "lint"
          ? ["lint", "--no-config", "--format", "json", fixture]
          : ["fmt", "--no-config", "--write", fixture];
    let expected: unknown;
    function invoke(side: string, pair: number, warmup: boolean) {
      const key = `${row.id}-${warmup ? "warmup" : pair}-${side}`;
      writeFileSync(fixture, source);
      rmSync(output, { recursive: true, force: true });
      const files = ["json", "stdout", "stderr"].map((extension) =>
        join(out, `${key}.${extension}`),
      );
      const command = [identity.builds[side].binary, ...args];
      const result = spawnSync(observer, [...files, "--", ...command], {
        cwd: work,
        env,
        encoding: "utf8",
        timeout: 120000,
      });
      json(`${key}-observer.json`, {
        command,
        status: result.status,
        signal: result.signal,
        error: result.error?.message,
        stdout: result.stdout,
        stderr: result.stderr,
      });
      assert.ifError(result.error);
      assert.equal(result.signal, null);
      assert.equal(result.status, 0, result.stderr);
      const usage = JSON.parse(readFileSync(files[0], "utf8")) as Usage;
      assert.equal(usage.exitCode, 0);
      assert.equal(usage.signal, 0);
      assert.ok(usage.wallNs > 0 && usage.userCpuUs + usage.systemCpuUs > 0 && usage.maxRssKiB > 0);
      let packet: unknown;
      if (row.operation === "build") {
        assert.deepEqual(readdirSync(output).sort(), ["ProfileCard.js"]);
        const bytes = readFileSync(join(output, "ProfileCard.js"));
        assert.ok(bytes.length > 100 && bytes.includes("profile-button"));
        writeFileSync(join(out, `${key}-output.js`), bytes);
        packet = { file: "ProfileCard.js", bytes: bytes.length, sha256: hash(bytes) };
      } else if (row.operation === "lint") {
        packet = JSON.parse(readFileSync(files[1], "utf8"));
        const reports = packet as Array<{
          errorCount: number;
          warningCount: number;
          messages: Array<{ ruleId: string }>;
        }>;
        assert.equal(reports.length, 1);
        assert.equal(reports[0].errorCount, 0);
        assert.equal(reports[0].warningCount, 1);
        assert.equal(reports[0].messages.length, 1);
        assert.equal(reports[0].messages[0].ruleId, "script/define-props-destructuring");
      } else {
        const bytes = readFileSync(fixture);
        assert.ok(!bytes.equals(Buffer.from(source)) && bytes.includes("defineProps"));
        writeFileSync(join(out, `${key}-formatted.vue`), bytes);
        packet = { bytes: bytes.length, sha256: hash(bytes) };
      }
      if (expected === undefined) expected = packet;
      assert.deepEqual(packet, expected, `${key}: complete product differs`);
      const record = {
        case: row.id,
        side,
        pair,
        warmup,
        command,
        inputSHA256: hash(source),
        packet,
        ...usage,
        cpuUs: usage.userCpuUs + usage.systemCpuUs,
        rawFiles: files.map((file) => ({ file, sha256: sha(file) })),
      };
      (warmup ? warmups : samples).push(record);
      json(warmup ? "warmups.json" : "samples.json", warmup ? warmups : samples);
    }
    for (const side of ["base", "head"]) invoke(side, -1, true);
    for (let pair = 0; pair < 9; pair++)
      for (const side of pair % 2 ? ["head", "base"] : ["base", "head"]) invoke(side, pair, false);
  }
  assert.equal(samples.length, 162);
  assert.equal(warmups.length, 18);
  for (const side of ["base", "head"])
    assert.equal(sha(identity.builds[side].binary), identity.builds[side].binarySHA256);
  const median = (values: number[]) =>
    values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
  const summary = cases.map((row) => ({
    case: row.id,
    metrics: Object.fromEntries(
      (["wallNs", "cpuUs", "maxRssKiB"] as const).map((field) => {
        const rows = samples.filter((sample) => sample.case === row.id);
        const ratios = Array.from(
          { length: 9 },
          (_, pair) =>
            rows.find((s) => s.side === "head" && s.pair === pair)![field] /
            rows.find((s) => s.side === "base" && s.pair === pair)![field],
        );
        return [
          field,
          {
            baseMedian: median(rows.filter((s) => s.side === "base").map((s) => s[field])),
            headMedian: median(rows.filter((s) => s.side === "head").map((s) => s[field])),
            medianPairedRatio: median(ratios),
            allPairedRatios: ratios,
          },
        ];
      }),
    ),
  }));
  json("summary.json", {
    summary,
    normalSamples: samples.length,
    warmups: warmups.length,
    environment: sourcePerfEnvironment(),
    scope:
      "Actual public Linux x64 GNU shipping CLI; fresh process with warm filesystem; one warmup per side/case, nine alternating pairs. Single-SFC builds and lint/fmt controls, not whole application builds. CPU is wait4 child us; wall includes fork/exec/wait; peak RSS is not a simultaneous process-tree peak. No hardware PMU or all-workload speed claim.",
  });
  console.log(
    `Verified ${samples.length} public shipping CLI samples and ${warmups.length} warmups with exact product equality`,
  );
}

if (process.argv[2] === "prepare") await prepare();
else if (process.argv[2] === "on-core") measure();
else if (process.argv[2] === "measure") {
  const allowed = readFileSync("/proc/self/status", "utf8").match(
    /^Cpus_allowed_list:\s*(.+)$/mu,
  )?.[1];
  const cpu = allowed?.split(/[,-]/u)[0];
  assert.match(cpu!, /^\d+$/u);
  json("affinity.json", { allowed, selected: cpu });
  const run = spawnSync(
    "taskset",
    ["-c", cpu!, process.execPath, fileURLToPath(import.meta.url), "on-core"],
    { env, stdio: "inherit", timeout: 120000 },
  );
  assert.ifError(run.error);
  process.exitCode = run.status ?? 1;
} else throw new Error("expected prepare or measure");
