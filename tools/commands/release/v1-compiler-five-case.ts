import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

import { isEntrypoint } from "../../support/command-runtime.ts";
import {
  compilerFiveCaseBundles,
  type CompilerAttempt,
} from "../../support/compat/v1/compiler-five-case-receipts.ts";
import {
  fileSha256,
  readCompilerOracle,
  type CompilerPacket,
} from "../../support/compat/v1/compiler-five-case-validation.ts";
import { digestV1FiveCaseValue } from "../../support/compat/v1/five-case-receipts.ts";
import { buildV1SupportMatrix } from "../../support/compat/v1/support-matrix.ts";
import { nativeProductInstalls } from "../../support/compat/v1/native-product-install.ts";
import {
  glyphHostReceipts,
  mapperHostReceipts,
  patinaHostReceipts,
} from "../../support/compat/v1/native-product-host.ts";
import { producePatina } from "../../support/compat/v1/patina-five-case-receipts.ts";
import { checkProduct } from "../../support/compat/v1/check-five-case-receipts.ts";
import { mapperProduct } from "../../support/compat/v1/mapper-five-case-receipts.ts";
import {
  museaNuxtProduct,
  museaProduct,
} from "../../support/compat/v1/musea-five-case/receipts.ts";
import { museaEditorProduct } from "../../support/compat/v1/musea-editor-five-case/receipts.ts";
import { museaMcpProduct } from "../../support/compat/v1/musea-mcp-five-case/receipts.ts";
import { nuxtProduct } from "../../support/compat/v1/nuxt-five-case/receipts.ts";
import { nuxt2Product } from "../../support/compat/v1/nuxt2-five-case/receipts.ts";
import { viteProduct } from "../../support/compat/v1/vite-five-case/receipts.ts";
import { produceProjects } from "../../support/compat/v1/project-five-case-receipts.ts";
import { produceGlyph } from "../../support/compat/v1/glyph-five-case-receipts.ts";
import { compilerHostReceipts } from "../../support/compat/v1/compiler-host.ts";
import {
  VDOM_SOURCE_KINDS,
  compilerFiveCaseConfiguration,
} from "../../support/compat/v1/compiler-five-case-plan.ts";

interface BuildReceipt {
  schema: string;
  source: string;
  runId: string;
  runAttempt: string;
  node: string;
  platform: string;
  arch: string;
  identity: { kind: string; token: string };
  binary: { filename: string; sha256: string };
  sourceFiles: Record<string, string>;
}

function positiveEnvironment(name: string): number {
  const value = process.env[name] ?? "";
  assert.match(value, /^[1-9][0-9]*$/u, name);
  const number = Number(value);
  assert.ok(Number.isSafeInteger(number));
  return number;
}

export function assertGeneratedNativeProducts(files: readonly string[]): void {
  const generated = new Set(["npm/native/index.js", "npm/native/index.d.ts"]);
  for (const file of files)
    assert.ok(generated.has(file), `source input changed during native build: ${file}`);
}

function main(): void {
  assert.equal(
    process.env.GITHUB_ACTIONS,
    "true",
    "qualification requires the actual Actions source build",
  );
  const platform = process.env.COMPILER_PLATFORM;
  assert.ok(platform === "linux" || platform === "darwin" || platform === "win32");
  assert.equal(process.platform, platform);
  const arch = process.env.COMPILER_ARCH;
  assert.ok(arch === "x64" || arch === "arm64");
  assert.equal(process.arch, arch);
  const node22 = process.argv.includes("--host-node22");
  const bun = process.argv.includes("--host-bun");
  assert.ok(!(node22 && bun));
  const replay = node22 || bun;
  const host = bun ? "bun" : node22 ? "node22" : "node24";
  // Admission merges every host artifact into one directory, so musl and GNU
  // bundles for the same architecture need distinct filenames.
  const libcSuffix = process.env.COMPILER_LIBC === "musl" ? "-musl" : "";
  assert.match(process.version, node22 ? /^v22\./u : /^v24\./u);
  const configuration = compilerFiveCaseConfiguration(
    process.env.COMPILER_SOURCE_KIND ?? "",
    process.env.COMPILER_BACKEND ?? "vdom",
  );
  assert.equal(process.env.COMPILER_FIXTURE, configuration.fixture, "closed fixture directory");
  const root = path.resolve(import.meta.dirname, "../../..");
  const primary = path.join(root, ".qualification/v1-compiler-five-case");
  if (platform !== "linux" || arch === "arm64" || replay) {
    assert.equal(configuration.backend, "vdom");
    assert.equal(configuration.sourceKind, "sfc-js");
  }
  if (replay) {
    assert.deepEqual(
      readFileSync(path.join(primary, "raw/source-build.json")),
      readFileSync(path.join(root, "npm/native/.artifacts/native/build-token-receipt.json")),
      "reuse the identical Node 24 build receipt for the replay consumer",
    );
  }
  const output = replay ? path.join(primary, "raw", host) : primary;
  const initial = observe(root, configuration, output);
  if (!configuration.vapor && configuration.sourceKind === "sfc-js") {
    // The other matrix jobs build independent images. Replay their languages
    // here so the host row is backed by one binary and one complete capture.
    const matrix = buildV1SupportMatrix();
    const captureHost = (backend: "vdom" | "vapor") => {
      const families = backend === "vdom" ? [initial] : [];
      for (const kind of VDOM_SOURCE_KINDS) {
        if (kind === configuration.sourceKind && backend === configuration.backend) continue;
        const next = compilerFiveCaseConfiguration(kind, backend);
        execFileSync(
          platform === "win32" ? process.execPath : "npm",
          [
            ...(platform === "win32"
              ? [path.join(path.dirname(process.execPath), "node_modules/npm/bin/npm-cli.js")]
              : []),
            "ci",
            "--ignore-scripts",
            "--no-audit",
            "--no-fund",
            "--prefix",
            path.join(root, next.fixture, "runtime"),
          ],
          { cwd: root, stdio: "inherit" },
        );
        const family = observe(root, next, path.join(output, "raw", "host", backend, kind));
        assert.equal(family.context.binarySha256, initial.context.binarySha256);
        assert.equal(family.context.buildToken, initial.context.buildToken);
        families.push(family);
      }
      return compilerHostReceipts(matrix, families);
    };
    const receipts = captureHost("vdom");
    receipts.receipts.push(...captureHost("vapor").receipts);
    receipts.receipts.push(...glyphHostReceipts(matrix, initial.context, initial.glyph));
    receipts.receipts.push(...patinaHostReceipts(matrix, initial.context, initial.patina));
    assert.ok(initial.mapper);
    receipts.receipts.push(
      ...mapperHostReceipts(matrix, initial.mapper.context, initial.mapper.bundles),
    );
    if (bun && platform === "linux" && arch === "x64") {
      const installer = process.env.VIZE_BUN_HOST_EXECUTABLE;
      assert.ok(installer);
      receipts.receipts.push(
        ...nativeProductInstalls(
          initial.context,
          root,
          initial.binary,
          path.join(output, "raw"),
          installer,
        ),
      );
      assert.equal(fileSha256(initial.binary), initial.context.binarySha256);
    }
    writeFileSync(
      path.join(output, `vdom-host-${platform}-${arch}${libcSuffix}-${host}.json`),
      JSON.stringify(receipts) + "\n",
      {
        flag: "wx",
      },
    );
  }
}

function observe(
  root: string,
  configuration: ReturnType<typeof compilerFiveCaseConfiguration>,
  output: string,
) {
  const source = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  assert.match(source, /^[0-9a-f]{40}$/u);
  assert.equal(source, process.env.SOURCE_SHA, "exact candidate checkout");
  const changedProducts = execFileSync("git", ["diff", "--name-only", "-z", "HEAD", "--"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter(Boolean);
  const productDiff = execFileSync("git", ["diff", "--binary", "HEAD", "--"], {
    cwd: root,
    encoding: "utf8",
  });
  const identity = {
    candidate: source,
    run: positiveEnvironment("GITHUB_RUN_ID"),
    runAttempt: positiveEnvironment("GITHUB_RUN_ATTEMPT"),
  };
  const nativeDirectory = path.join(root, "npm/native");
  const receiptFile = path.join(nativeDirectory, ".artifacts/native/build-token-receipt.json");
  const receipt = JSON.parse(readFileSync(receiptFile, "utf8")) as BuildReceipt;
  assert.equal(receipt.schema, "vize.native-image-build-token.v1");
  assert.equal(receipt.source, source);
  assert.equal(receipt.runId, String(identity.run));
  assert.equal(receipt.runAttempt, String(identity.runAttempt));
  assert.match(receipt.node, /^v24\./u);
  if (process.versions.node.startsWith("24.")) assert.equal(receipt.node, process.version);
  assert.equal(receipt.platform, process.platform);
  assert.equal(receipt.arch, process.arch);
  assert.equal(receipt.identity.kind, "native");
  assert.match(receipt.identity.token, /^[0-9a-f]{32}$/u);
  assert.equal(path.basename(receipt.binary.filename), receipt.binary.filename);
  const binary = realpathSync(path.join(nativeDirectory, receipt.binary.filename));
  assert.equal(fileSha256(binary), receipt.binary.sha256);
  assert.ok(Object.hasOwn(receipt.sourceFiles, "crates/vize_vitrine/build.rs"));
  assert.ok(Object.hasOwn(receipt.sourceFiles, "npm/native/scripts/native-build-receipt.mjs"));
  for (const [file, sha] of Object.entries(receipt.sourceFiles))
    assert.equal(fileSha256(path.join(root, file)), sha, file);
  const fixture = readCompilerOracle(root, configuration.sourceKind, configuration.backend);
  const dependencyFiles = [
    "Cargo.lock",
    "pnpm-lock.yaml",
    `${configuration.fixture}/runtime/package-lock.json`,
  ];
  const dependencySha256 = digestV1FiveCaseValue(
    Object.fromEntries(dependencyFiles.map((file) => [file, fileSha256(path.join(root, file))])),
  );
  assert.equal(existsSync(output), false, "refuse stale qualification output");
  const raw = path.join(output, "raw");
  mkdirSync(raw, { recursive: true });
  writeFileSync(path.join(raw, "source-build.json"), readFileSync(receiptFile));
  writeFileSync(
    path.join(raw, "source-build-products.json"),
    `${JSON.stringify(changedProducts)}\n`,
  );
  writeFileSync(path.join(raw, "source-build-products.diff"), productDiff);
  assertGeneratedNativeProducts(changedProducts);
  const bun = process.argv.includes("--host-bun");
  const executable = bun ? process.env.VIZE_BUN_HOST_EXECUTABLE : process.execPath;
  assert.ok(executable && path.isAbsolute(executable));
  if (bun)
    assert.equal(execFileSync(executable, ["--version"], { encoding: "utf8" }).trim(), "1.3.14");
  const attempts: CompilerAttempt[] = [];
  const worker = path.join(root, "tools/support/compat/v1/compiler-five-case-worker.ts");
  for (const lane of ["source", "candidate"]) {
    const directory = path.join(raw, lane);
    const argv = [
      worker,
      root,
      nativeDirectory,
      directory,
      configuration.sourceKind,
      configuration.backend,
    ];
    const result = spawnSync(executable, argv, {
      cwd: root,
      encoding: "buffer",
      timeout: 180_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    const attempt = {
      status: result.status,
      signal: result.signal,
      processError: result.error?.message ?? null,
      stdoutBase64: result.stdout?.toString("base64") ?? "",
      stderrBase64: result.stderr?.toString("base64") ?? "",
    };
    writeFileSync(
      path.join(raw, `${lane}-process.json`),
      `${JSON.stringify({ executable, argv, ...attempt }, null, 2)}\n`,
    );
    const packetFile = path.join(directory, "packet.json");
    attempts.push({
      ...attempt,
      packet: existsSync(packetFile)
        ? (JSON.parse(readFileSync(packetFile, "utf8")) as CompilerPacket)
        : null,
    });
  }
  const architecture = process.arch;
  assert.ok(architecture === "arm64" || architecture === "x64");
  const context = {
    ...(process.env.COMPILER_LIBC === "musl" ? { libc: "musl" as const } : {}),
    platform: process.platform as "linux" | "darwin" | "win32",
    architecture: architecture as "arm64" | "x64",
    ...identity,
    sourceKind: configuration.sourceKind,
    backend: configuration.backend,
    job: process.env.GITHUB_JOB ?? "",
    fixtureSha256: fixture.fixtureSha256,
    dependencySha256,
    binarySha256: receipt.binary.sha256,
    buildToken: receipt.identity.token,
    ...(bun ? { runtimeBun: "1.3.14" } : { runtimeNode: process.version }),
  };
  // Both raw process attempts and all observations precede the verdict.
  writeFileSync(
    path.join(raw, "report.json"),
    `${JSON.stringify({ context, attempts }, null, 2)}\n`,
  );
  assert.equal(
    execFileSync("git", ["diff", "--binary", "HEAD", "--"], { cwd: root, encoding: "utf8" }),
    productDiff,
    "source inputs and generated native facade unchanged during capture",
  );
  for (const attempt of attempts)
    if (attempt.packet)
      assert.equal(
        realpathSync(attempt.packet.nativeIdentity.path),
        binary,
        "loaded source image, never a registry fallback",
      );
  const bundles = compilerFiveCaseBundles(
    root,
    buildV1SupportMatrix(),
    context,
    fixture.oracle,
    attempts,
  );
  assert.equal(fileSha256(binary), receipt.binary.sha256, "source image unchanged during capture");
  const directory = path.join(output, "bundles");
  mkdirSync(directory);
  for (const bundle of bundles)
    writeFileSync(
      path.join(directory, `${configuration.receiptPrefix}-${bundle.shardIndex}.json`),
      `${JSON.stringify(bundle, null, 2)}\n`,
    );
  const glyph =
    configuration.backend === "vdom" && configuration.sourceKind === "sfc-js"
      ? produceGlyph(context, binary, raw, directory, executable)
      : [];
  const patina =
    configuration.backend === "vdom" && configuration.sourceKind === "sfc-js"
      ? producePatina(context, binary, raw, directory, executable)
      : [];
  const mapper =
    configuration.backend === "vdom" && configuration.sourceKind === "sfc-js"
      ? produceProjects(mapperProduct, context, root, binary, raw, directory, executable)
      : null;
  // Host replays wait until every declared source kind has five cases.
  if (
    mapper &&
    context.platform === "linux" &&
    architecture === "x64" &&
    process.env.COMPILER_LIBC !== "musl" &&
    !bun &&
    !process.argv.includes("--host-node22")
  ) {
    produceProjects(checkProduct, context, root, binary, raw, directory, executable);
    produceProjects(viteProduct, context, root, binary, raw, directory, executable);
    produceProjects(nuxtProduct, context, root, binary, raw, directory, executable);
    produceProjects(nuxt2Product, context, root, binary, raw, directory, executable);
    produceProjects(museaProduct, context, root, binary, raw, directory, executable);
    produceProjects(museaMcpProduct, context, root, binary, raw, directory, executable);
    produceProjects(museaNuxtProduct, context, root, binary, raw, directory, executable);
    produceProjects(museaEditorProduct, context, root, binary, raw, directory, executable);
  }
  assert.equal(fileSha256(binary), receipt.binary.sha256);
  console.log(
    `Produced 5 actual ${configuration.backend}/${configuration.sourceKind} selectors from 60 compiler observations`,
  );
  return { context, bundles, glyph, patina, mapper, binary };
}

if (isEntrypoint(import.meta.url)) main();
