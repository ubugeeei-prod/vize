/** Existing-provider receiver operations; no native compilation or publication. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { hash, json, save } from "./content-mapper-provider-custody.ts";
import { runColdHost } from "./content-mapper-replay-host-run.ts";
import { parseHostRun } from "./typecheck-corpus-pair-parse.ts";

export type Host = "tsrs-fast" | "ts7-default";
export type Consumer = {
  id: "A" | "B" | "C";
  root: string;
  cli: string;
  manifest: string;
  image: { path: string; sha256: string; bytes: number; dev: number; ino: number };
  expectedToken?: string;
  immutable: Record<string, string>;
  packages: Record<string, { version: string; manifestSha256: string }>;
  hosts: Record<Host, { executable: string; sha256: string; bytes: number }>;
};

function* regularFiles(root: string): Generator<string> {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const file = join(root, entry.name);
    assert.equal(entry.isSymbolicLink(), false, `unexpected package symlink: ${file}`);
    if (entry.isDirectory()) yield* regularFiles(file);
    else {
      assert.equal(entry.isFile(), true, `regular package file required: ${file}`);
      yield file;
    }
  }
}

export function cleanEnvironment(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    const upper = key.toUpperCase();
    if (
      /^(VIZE_|NAPI_|DYLD_|LD_|TSRS_|RAYON_|MI_)/u.test(upper) ||
      /TOKEN|SECRET|PASSWORD/u.test(upper) ||
      [
        "NODE_OPTIONS",
        "NODE_PATH",
        "NODE_COMPILE_CACHE",
        "GOMAXPROCS",
        "MALLOC_CONF",
        "NPM_CONFIG_REGISTRY",
        "NPM_CONFIG_USERCONFIG",
      ].includes(upper)
    )
      delete env[key];
  }
  return {
    ...env,
    PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
    NODE_DISABLE_COMPILE_CACHE: "1",
    VIZE_CONFIG_CACHE: "0",
    NO_COLOR: "1",
    FORCE_COLOR: "0",
    LC_ALL: "C",
    ...extra,
  };
}

function withEnvironment<T>(extra: NodeJS.ProcessEnv, action: () => T): T {
  const original = process.env;
  process.env = cleanEnvironment(extra);
  try {
    return action();
  } finally {
    process.env = original;
  }
}

function runtime(): void {
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(process.version, "v24.14.1", "the reviewed receiver uses actual Node24.14.1");
}

/** Resolve the actual GNU optional-package checker executables before recording custody. */
export function installedCheckerHosts(root: string): Consumer["hosts"] {
  return Object.fromEntries(
    [
      ["tsrs-fast", join(root, "node_modules/@tsrs/linux-x64-gnu/tsrs")],
      ["ts7-default", join(root, "node_modules/@typescript/typescript-linux-x64/lib/tsc")],
    ].map(([host, file]) => {
      const executable = realpathSync(file!),
        bytes = readFileSync(executable);
      assert.equal(bytes.subarray(0, 4).toString("hex"), "7f454c46", "actual checker ELF required");
      return [host, { executable, sha256: hash(bytes), bytes: bytes.length }];
    }),
  ) as Consumer["hosts"];
}

export function assertConsumerUnchanged(consumer: Consumer): void {
  for (const [file, expected] of Object.entries(consumer.immutable)) {
    assert.equal(hash(readFileSync(file)), expected, `installed package bytes changed: ${file}`);
  }
  const actual = statSync(consumer.image.path);
  assert.equal(actual.dev, consumer.image.dev);
  assert.equal(actual.ino, consumer.image.ino);
  assert.equal(actual.size, consumer.image.bytes);
}

/** Bind every installed current CLI/SDK/native byte to the frozen package tarballs. */
export function verifyInstalledPack(archive: string, destination: string): void {
  const records: Array<{ file: string; sha256: string }> = JSON.parse(
    execFileSync(
      "python3",
      [
        "-c",
        `
import hashlib, json, pathlib, sys, tarfile
records, seen = [], set()
with tarfile.open(sys.argv[1], 'r:gz') as tar:
    for member in tar:
        p = pathlib.PurePosixPath(member.name)
        assert not p.is_absolute() and '..' not in p.parts and '\\\\' not in member.name
        assert p.parts and p.parts[0] == 'package', 'npm package member required'
        assert member.name not in seen, 'duplicate tar member'
        seen.add(member.name)
        if member.isdir(): continue
        assert member.isfile() and len(p.parts) > 1, 'regular tar member required'
        f = tar.extractfile(member)
        assert f is not None
        records.append({'file': '/'.join(p.parts[1:]), 'sha256': hashlib.sha256(f.read()).hexdigest()})
assert records, 'empty source package'
print(json.dumps(records))
`,
        archive,
      ],
      { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
    ),
  );
  for (const record of records) {
    const file = join(destination, record.file);
    assert.equal(lstatSync(file).isFile(), true, "installed source package member is not regular");
    assert.equal(
      hash(readFileSync(file)),
      record.sha256,
      `installed source package differs: ${record.file}`,
    );
  }
}

/** Npm scripts stay disabled; all image inspection here is static, before first load. */
export function installConsumers(
  providerStage: string,
  out: string,
  delivery: "public-source-public" | "source-only" = "public-source-public",
): Consumer[] {
  assert.ok(delivery === "public-source-public" || delivery === "source-only");
  runtime();
  mkdirSync(out, { recursive: true });
  const npm = realpathSync(
    join(dirname(process.execPath), "../lib/node_modules/npm/bin/npm-cli.js"),
  );
  const producer = json(join(providerStage, "producer.json"));
  const consumers: Consumer[] = [];
  for (const id of ["A", "B", "C"] as const) {
    const sourceDelivery = delivery === "source-only" || id === "B";
    const root = join(realpathSync(out), id);
    mkdirSync(root);
    const dependencies = {
      vize: sourceDelivery ? `file:${join(providerStage, "packs/cli.tgz")}` : "0.815.0",
      "@vizejs/native": sourceDelivery
        ? `file:${join(providerStage, "packs/native.tgz")}`
        : "0.815.0",
      "@vizejs/native-linux-x64-gnu": sourceDelivery
        ? `file:${join(providerStage, "packs/platform.tgz")}`
        : "0.815.0",
      vue: "3.5.46",
      tsrs: "0.23.0-ts7.1.0-beta",
      typescript: "7.1.0-beta",
      ts6: "npm:typescript@6.0.3",
    };
    save(join(root, "package.json"), {
      name: `vize-existing-provider-${id.toLowerCase()}`,
      private: true,
      dependencies,
    });
    const installed = spawnSync(
      process.execPath,
      [
        npm,
        "install",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "--include=optional",
        "--save-exact",
        "--registry=https://registry.npmjs.org",
      ],
      {
        cwd: root,
        env: cleanEnvironment(),
        encoding: "utf8",
        timeout: 300_000,
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    writeFileSync(join(root, "install.stdout"), installed.stdout ?? "");
    writeFileSync(join(root, "install.stderr"), installed.stderr ?? "");
    assert.equal(installed.error, undefined);
    assert.equal(installed.status, 0, installed.stderr);
    if (sourceDelivery) {
      for (const [pack, installedPackage] of [
        ["cli", "vize"],
        ["native", "@vizejs/native"],
        ["platform", "@vizejs/native-linux-x64-gnu"],
      ]) {
        verifyInstalledPack(
          join(providerStage, `packs/${pack}.tgz`),
          join(root, "node_modules", installedPackage!),
        );
      }
    }
    const manifest = join(root, "node_modules/vize/package.json");
    const value = json(manifest);
    assert.deepEqual(value.typescript.contentMapper.exec, ["node", "./bin/vize", "content-mapper"]);
    const scoped = join(root, "node_modules/@vizejs");
    const nativePackages = readdirSync(scoped).filter(
      (name) => name === "native" || name.startsWith("native-"),
    );
    assert.deepEqual(
      nativePackages.sort(),
      ["native", "native-linux-x64-gnu"],
      "alternate native/WASI routes are not admitted",
    );
    const files = nativePackages.flatMap((name) => [...regularFiles(join(scoped, name))]);
    assert.equal(
      files.some((file) => /\.wasi\.|\.wasm$/iu.test(file)),
      false,
      "WASI route present",
    );
    const images = files.filter((file) => file.endsWith(".node"));
    assert.equal(images.length, 1, "one physical GNU native image required");
    const imagePath = realpathSync(images[0]!);
    assert.equal(
      imagePath,
      realpathSync(join(scoped, "native-linux-x64-gnu/vize-vitrine.linux-x64-gnu.node")),
    );
    const imageBytes = readFileSync(imagePath);
    assert.equal(
      imageBytes.subarray(0, 4).toString("hex"),
      "7f454c46",
      "ELF native image required",
    );
    assert.equal(imageBytes[4], 2, "64-bit ELF required");
    assert.equal(imageBytes.readUInt16LE(18), 62, "x86-64 ELF required");
    const metadata = statSync(imagePath);
    const hosts = installedCheckerHosts(root);
    const immutable = Object.fromEntries(
      [
        ...regularFiles(join(root, "node_modules/vize")),
        ...files,
        ...regularFiles(join(root, "node_modules/tsrs")),
        ...regularFiles(join(root, "node_modules/typescript")),
        ...Object.values(hosts).map((host) => host.executable),
      ].map((file) => [file, hash(readFileSync(file))]),
    );
    const packages = Object.fromEntries(
      [
        "vize",
        "@vizejs/native",
        "@vizejs/native-linux-x64-gnu",
        "vue",
        "tsrs",
        "typescript",
        "ts6",
        "@tsrs/linux-x64-gnu",
        "@typescript/typescript-linux-x64",
      ].map((name) => {
        const bytes = readFileSync(join(root, "node_modules", name, "package.json"));
        return [
          name,
          { version: JSON.parse(bytes.toString()).version, manifestSha256: hash(bytes) },
        ];
      }),
    );
    const lock = json(join(root, "package-lock.json"));
    for (const name of Object.keys(packages)) {
      const entry = lock.packages[`node_modules/${name}`];
      assert.equal(entry.version, packages[name]!.version);
      assert.match(entry.integrity, /^sha512-[A-Za-z0-9+/]+=*$/u);
      if (
        !sourceDelivery ||
        !["vize", "@vizejs/native", "@vizejs/native-linux-x64-gnu"].includes(name)
      )
        assert.ok(
          entry.resolved.startsWith("https://registry.npmjs.org/"),
          "official public registry required",
        );
    }
    const consumer: Consumer = {
      id,
      root,
      cli: join(root, "node_modules/vize/bin/vize"),
      manifest,
      image: {
        path: imagePath,
        sha256: hash(imageBytes),
        bytes: imageBytes.length,
        dev: metadata.dev,
        ino: metadata.ino,
      },
      expectedToken: sourceDelivery ? producer.identity.token : undefined,
      immutable,
      packages,
      hosts,
    };
    if (sourceDelivery) {
      assert.equal(consumer.image.sha256, producer.binary.sha256);
      assert.equal(consumer.image.bytes, producer.binary.bytes);
    } else {
      assert.equal(packages.vize!.version, "0.815.0");
      assert.equal(packages["@vizejs/native"]!.version, "0.815.0");
    }
    assert.equal(packages.vue!.version, "3.5.46");
    assert.equal(packages.tsrs!.version, "0.23.0-ts7.1.0-beta");
    assert.equal(packages.typescript!.version, "7.1.0-beta");
    assert.equal(packages.ts6!.version, "6.0.3");
    save(join(root, "installation.json"), {
      consumer,
      lockSha256: hash(readFileSync(join(root, "package-lock.json"))),
      node: {
        executable: realpathSync(process.execPath),
        sha256: hash(readFileSync(process.execPath)),
        version: process.version,
      },
      noScripts: true,
      nativeImageLoaded: false,
    });
    consumers.push(consumer);
  }
  const [a, , c] = consumers;
  assert.equal(a!.image.sha256, c!.image.sha256, "A/A image bytes differ");
  assert.notEqual(
    `${a!.image.dev}:${a!.image.ino}`,
    `${c!.image.dev}:${c!.image.ino}`,
    "A/A images must have independent physical inodes",
  );
  assert.deepEqual(a!.packages, c!.packages, "A/A package identities differ");
  const relativeBytes = (consumer: Consumer) =>
    Object.fromEntries(
      Object.entries(consumer.immutable).map(([file, digest]) => [
        relative(consumer.root, file),
        digest,
      ]),
    );
  assert.deepEqual(relativeBytes(a!), relativeBytes(c!), "A/A package or host bytes differ");
  save(join(out, "consumers.json"), consumers);
  return consumers;
}

function evidenceOutside(corpusRoot: string, evidence: string): string {
  const root = realpathSync(corpusRoot);
  let ancestor = resolve(evidence);
  const missing: string[] = [];
  for (;;) {
    try {
      ancestor = join(realpathSync(ancestor), ...missing);
      break;
    } catch (error) {
      assert.equal(
        lstatSync(ancestor, { throwIfNoEntry: false })?.isSymbolicLink(),
        undefined,
        "unresolved evidence symlink",
      );
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || dirname(ancestor) === ancestor)
        throw error;
      missing.unshift(basename(ancestor));
      ancestor = dirname(ancestor);
    }
  }
  const distance = relative(root, ancestor);
  assert.ok(
    distance !== "" &&
      (isAbsolute(distance) || distance === ".." || distance.startsWith(`..${sep}`)),
    "evidence must be outside the complete corpus",
  );
  mkdirSync(ancestor, { recursive: true });
  return realpathSync(ancestor);
}

/** Only one reviewed count override; arbitrary flags and fast-backend overrides are refused. */
export function checkerCountArguments(host: Host, checkerCount?: 16): string[] {
  if (checkerCount === undefined) return [];
  assert.equal(host, "ts7-default");
  assert.equal(checkerCount, 16);
  return ["--checkers", "16"];
}

function invocation(consumer: Consumer, host: Host, checkerCount?: 16): string[] {
  const executable = join(
    consumer.root,
    "node_modules",
    host === "tsrs-fast" ? "tsrs/bin/tsrs" : "typescript/bin/tsc",
  );
  assert.ok(existsSync(executable));
  return [
    executable,
    ...(host === "tsrs-fast" ? ["--fast"] : []),
    "-p",
    "tsconfig.vize.json",
    "--noEmit",
    "--incremental",
    "false",
    "--runExternalCode",
    "--extendedDiagnostics",
    "--pretty",
    "false",
    ...checkerCountArguments(host, checkerCount),
  ];
}

export function measure(
  consumer: Consumer,
  caseRoot: string,
  evidence: string,
  corpusRoot: string,
  host: Host,
  phase: string,
  checkerCount?: 16,
) {
  runtime();
  const output = evidenceOutside(corpusRoot, evidence);
  const resources = join(mkdtempSync(join(output, "resource-")), "gnu-time.raw.txt");
  const args = invocation(consumer, host, checkerCount);
  const format =
    '{"userSeconds":%U,"systemSeconds":%S,"maxRssKiB":%M,"elapsedSeconds":%e,"exit":%x}';
  const run = withEnvironment({}, () =>
    runColdHost(
      "/usr/bin/time",
      ["-f", format, "-o", resources, process.execPath, ...args],
      caseRoot,
      output,
      corpusRoot,
    ),
  );
  const raw = readFileSync(resources, "utf8");
  const records = raw.split("\n").filter((line) => line.startsWith("{"));
  assert.equal(records.length, 1, "one complete GNU time record required");
  const usage = JSON.parse(records[0]!);
  for (const key of ["userSeconds", "systemSeconds", "maxRssKiB", "elapsedSeconds"])
    assert.ok(Number.isFinite(usage[key]) && usage[key] >= 0);
  assert.equal(usage.exit, run.result.status);
  const parsed = parseHostRun(run.result, caseRoot);
  return {
    phase,
    logicalCommand: [process.execPath, ...args],
    wallMs: run.wallMs,
    identity: run.identity,
    diagnostics: parsed.diagnostics,
    stats: parsed.stats,
    receipt: run.receipt,
    resources: {
      ...usage,
      raw,
      file: resources,
      scope:
        "raw GNU time; whole wall includes its supervisor; not concurrent process-tree RSS/PSS",
    },
  };
}

const preload = String.raw`
const assert=require('node:assert/strict'),fs=require('node:fs'),Module=require('node:module'),crypto=require('node:crypto');
const cache=Module.enableCompileCache();assert.equal(cache.status,Module.constants.compileCacheStatus.DISABLED);assert.equal(Module.getCompileCacheDir(),undefined);
const wanted=process.env.VIZE_PROVIDER_OBSERVER_IMAGE,proof=process.env.VIZE_PROVIDER_OBSERVER_PROOF;
const original=Module._extensions['.node'];
Module._extensions['.node']=function(module,filename){original(module,filename);if(fs.realpathSync(filename)!==wanted)return;
const getter=module.exports.getNativeBuildToken;assert.equal(typeof getter,'function');const token=getter();assert.match(token,/^[a-f0-9]{32}$/);
const bytes=fs.readFileSync(filename);const record={scope:'untimed actual native load',pid:process.pid,argv:process.argv,cwd:process.cwd(),node:process.version,executable:fs.realpathSync(process.execPath),image:fs.realpathSync(filename),imageSha256:crypto.createHash('sha256').update(bytes).digest('hex'),token,compileCacheDisabled:true,compileCacheDirectory:Module.getCompileCacheDir()??null};
fs.writeFileSync(proof+'.pending',JSON.stringify(record)+'\n',{flag:'wx'});fs.renameSync(proof+'.pending',proof);};
`;

/** The only manifest mutation is isolated, untimed and restored even on failure. */
export function capture(
  consumer: Consumer,
  giantRoot: string,
  evidence: string,
  corpusRoot: string,
  host: Host,
) {
  runtime();
  assertConsumerUnchanged(consumer);
  const output = evidenceOutside(corpusRoot, evidence);
  const packetDirectory = join(output, "packet");
  assert.equal(existsSync(packetDirectory), false, "packet evidence must be fresh");
  const nativeProof = join(output, "native-load.json");
  const preloadPath = join(output, "native-load-preload.cjs");
  writeFileSync(preloadPath, preload);
  const original = readFileSync(consumer.manifest);
  const manifest = JSON.parse(original.toString());
  const proxy = fileURLToPath(new URL("./content-mapper-packet-proxy.ts", import.meta.url));
  manifest.typescript.contentMapper.exec = [
    "node",
    proxy,
    packetDirectory,
    process.execPath,
    consumer.cli,
    "content-mapper",
  ];
  let result: ReturnType<typeof runColdHost> | undefined;
  try {
    writeFileSync(consumer.manifest, JSON.stringify(manifest));
    result = withEnvironment(
      {
        NODE_OPTIONS: `--require=${JSON.stringify(preloadPath)}`,
        VIZE_PROVIDER_OBSERVER_IMAGE: consumer.image.path,
        VIZE_PROVIDER_OBSERVER_PROOF: nativeProof,
      },
      () =>
        runColdHost(process.execPath, invocation(consumer, host), giantRoot, output, corpusRoot),
    );
  } finally {
    writeFileSync(consumer.manifest, original);
  }
  assert.ok(result);
  assertConsumerUnchanged(consumer);
  const proof = json(nativeProof);
  assert.equal(proof.node, process.version);
  assert.equal(proof.executable, realpathSync(process.execPath));
  assert.equal(proof.image, consumer.image.path);
  assert.equal(proof.imageSha256, consumer.image.sha256);
  assert.equal(proof.compileCacheDisabled, true);
  assert.equal(proof.compileCacheDirectory, null);
  assert.equal(proof.argv[1], consumer.cli);
  assert.equal(proof.argv[2], "content-mapper");
  if (consumer.expectedToken) assert.equal(proof.token, consumer.expectedToken);
  assert.equal(json(join(packetDirectory, "packet.json")).transforms, 1);
  const parsed = parseHostRun(result.result, giantRoot);
  return {
    scope: "untimed packet/native custody; wall deliberately discarded",
    host,
    packetDirectory,
    nativeProof,
    manifestRestored: true,
    identity: result.identity,
    diagnostics: parsed.diagnostics,
    stats: parsed.stats,
    receipt: result.receipt,
  };
}
