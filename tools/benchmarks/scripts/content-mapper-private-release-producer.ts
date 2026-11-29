/** One private Linux release NAPI build and same-source JS packs; no publication. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  closeSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { hash, json, safeMember, save } from "./content-mapper-provider-custody.ts";
import { cleanEnvironment } from "./content-mapper-provider-runtime.ts";
import {
  PRIVATE_RELEASE_RECIPE,
  validatePrivateSource,
} from "./content-mapper-release-provider.ts";

export function privateBuildEnvironment(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env = cleanEnvironment();
  for (const key of Object.keys(env))
    if (
      /^(GIT_|CARGO_PROFILE_|CARGO_ENCODED_RUSTFLAGS$|CARGO_BUILD_RUSTFLAGS$|CARGO_BUILD_RUSTC(?:_|$)|CARGO_TARGET_.*RUSTFLAGS$|RUSTFLAGS$|RUSTC(?:_|$))/u.test(
        key,
      )
    )
      delete env[key];
  return {
    ...env,
    PATH: `${dirname(process.execPath)}:${process.env.PATH}`,
    RUSTUP_TOOLCHAIN: PRIVATE_RELEASE_RECIPE.rustToolchain,
    ...PRIVATE_RELEASE_RECIPE.profileEnvironment,
    ...extra,
  };
}

/** Preserve raw successful compilation before any normalization, JS build or identity check. */
export function retainDiagnosticNativeBuild(source: string, output: string): void {
  const receiptPath = join(output, "release-build.json"),
    filename = "vize-vitrine.linux-x64-gnu.node";
  const diagnostic = join(output, "diagnostic-native-build");
  mkdirSync(diagnostic);
  copyFileSync(join(source, "npm/native", filename), join(diagnostic, filename));
  copyFileSync(receiptPath, join(diagnostic, "release-build.json"));
  for (const file of ["index.js", "index.d.ts"])
    copyFileSync(join(source, "npm/native", file), join(diagnostic, file));
  const image = readFileSync(join(diagnostic, filename)),
    receipt = json(receiptPath);
  save(join(diagnostic, "scope.json"), {
    scope:
      "Raw compilation diagnostics before entrypoint normalization; no functional, native-load, performance, cold or admission credit",
    image: { bytes: image.length, sha256: hash(image) },
    releaseBuildSha256: hash(readFileSync(receiptPath)),
    generated: Object.fromEntries(
      ["index.js", "index.d.ts"].map((file) => [file, hash(readFileSync(join(diagnostic, file)))]),
    ),
    qualified: false,
  });
  assert.equal(receipt.nodeFile, filename);
  assert.equal(image.length, receipt.bytes);
  assert.equal(hash(image), receipt.sha256);
}

export async function main(args = process.argv.slice(2)): Promise<void> {
  const hinted = parseArgs({
    args,
    options: { out: { type: "string" } },
    strict: false,
    allowPositionals: true,
  }).values.out;
  if (typeof hinted === "string" && existsSync(resolve(hinted)))
    rmSync(join(resolve(hinted), "complete.json"), { force: true });
  const { values } = parseArgs({
    args,
    options: {
      "source-config": { type: "string" },
      source: { type: "string" },
      out: { type: "string" },
    },
  });
  assert.ok(values["source-config"] && values.source && values.out);
  assert.equal(process.env.GITHUB_ACTIONS, "true", "private builder is Actions-only");
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(process.version, "v24.14.1");
  const gitEnvironment = { ...process.env };
  for (const key of Object.keys(gitEnvironment))
    if (key.startsWith("GIT_")) delete gitEnvironment[key];
  Object.assign(gitEnvironment, {
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_ATTR_NOSYSTEM: "1",
    LC_ALL: "C",
  });
  const git = (cwd: string, ...argv: string[]): string =>
    execFileSync(
      "git",
      [
        "-c",
        "core.autocrlf=false",
        "-c",
        "core.filemode=true",
        "-c",
        "diff.algorithm=myers",
        ...argv,
      ],
      {
        cwd,
        env: gitEnvironment,
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
      },
    );
  const driver = git(process.cwd(), "rev-parse", "HEAD").trim();
  assert.equal(driver, process.env.GITHUB_SHA);
  assert.equal(driver, process.env.REVIEWED_OBSERVER_SHA);
  assert.equal(git(process.cwd(), "status", "--porcelain", "--untracked-files=all"), "");
  const configuration = json(resolve(values["source-config"]));
  validatePrivateSource(configuration);
  assert.equal(configuration.source, process.env.EXPECTED_PROVIDER_HEAD);
  const source = realpathSync(values.source),
    output = resolve(values.out);
  assert.equal(git(source, "rev-parse", "HEAD").trim(), configuration.source);
  assert.equal(git(source, "rev-parse", "HEAD^{tree}").trim(), configuration.tree);
  assert.equal(git(source, "status", "--porcelain", "--untracked-files=all"), "");
  const inputHashes = {
    ...configuration.sourceFiles,
    ...configuration.sdkSources,
    ...configuration.emitterSources,
  };
  for (const [file, expected] of Object.entries(inputHashes))
    assert.equal(
      hash(readFileSync(join(source, file))),
      expected,
      `frozen producer source changed: ${file}`,
    );
  for (const file of ["npm/native/package.json", "npm/cli/package.json"])
    assert.equal(json(join(source, file)).version, configuration.version);
  mkdirSync(output);
  save(join(output, "private-source.json"), configuration);
  const bindings = Object.fromEntries(
    ["npm/native/index.js", "npm/native/index.d.ts"].map((file) => {
      const text = readFileSync(join(source, file), "utf8");
      return [file, { beforeText: text, afterText: "", beforeSha256: hash(text), afterSha256: "" }];
    }),
  );
  const env = privateBuildEnvironment({
    VIZE_RELEASE_BUILD: "1",
    VIZE_RELEASE_VERSION: configuration.version,
    VIZE_NATIVE_BUILD_RECEIPT: join(output, "release-build.json"),
  });
  const run = (label: string, command: string, argv: string[], cwd = source, extra = env): void => {
    const stdout = openSync(join(output, `${label}.stdout`), "wx"),
      stderr = openSync(join(output, `${label}.stderr`), "wx");
    try {
      const result = spawnSync(command, argv, {
        cwd,
        env: extra,
        stdio: ["ignore", stdout, stderr],
        timeout: 45 * 60_000,
      });
      save(join(output, `${label}.process.json`), {
        command,
        args: argv,
        cwd,
        status: result.status,
        signal: result.signal,
        error: result.error?.message ?? null,
      });
      assert.equal(result.error, undefined, `${label} failed`);
      assert.equal(result.signal, null, `${label} interrupted`);
      assert.equal(result.status, 0, `${label}: see retained stdout/stderr`);
    } finally {
      closeSync(stdout);
      closeSync(stderr);
    }
  };
  run("install", "vp", [
    "install",
    "--frozen-lockfile",
    "--prefer-offline",
    "--filter",
    "./npm/cli...",
    "--filter",
    "./npm/native...",
  ]);
  assert.equal(git(source, "status", "--porcelain", "--untracked-files=all"), "");
  const toolchain = {
    rustc: execFileSync("rustc", ["-Vv"], { cwd: source, env, encoding: "utf8" }),
    cargo: execFileSync("cargo", ["-V"], { cwd: source, env, encoding: "utf8" }),
    node: process.version,
    nodeSha256: hash(readFileSync(process.execPath)),
  };
  assert.match(toolchain.rustc, /^rustc 1\.100\.0 /u);
  save(join(output, "build-environment.json"), {
    recipe: PRIVATE_RELEASE_RECIPE,
    toolchain,
    targetDirectory: env.CARGO_TARGET_DIR ?? null,
  });
  run("native-build", process.execPath, PRIVATE_RELEASE_RECIPE.nativeCommand.slice(1));
  retainDiagnosticNativeBuild(source, output);
  run("native-entrypoint-sync", process.execPath, PRIVATE_RELEASE_RECIPE.syncCommand.slice(1));
  run("cli-build", "vp", PRIVATE_RELEASE_RECIPE.cliCommand.slice(1));
  // Reuse the source producer's actual native-load/token receipt, not a synthetic token.
  run("native-token", process.execPath, ["npm/native/scripts/native-build-receipt.mjs"], source, {
    ...env,
    GITHUB_SHA: configuration.source,
  });
  copyFileSync(
    join(source, "npm/native/.artifacts/native/build-token-receipt.json"),
    join(output, "producer-native.json"),
  );
  const producer = json(join(output, "producer-native.json"));
  const releaseBuild = json(join(output, "release-build.json"));
  assert.equal(releaseBuild.source, configuration.source);
  assert.equal(releaseBuild.releaseVersion, configuration.version);
  assert.equal(releaseBuild.nodeFile, producer.binary.filename);
  assert.equal(releaseBuild.bytes, producer.binary.bytes);
  assert.equal(releaseBuild.sha256, producer.binary.sha256);
  assert.equal(releaseBuild.nativeBuildToken, producer.identity.token);
  const image = join(source, "npm/native", producer.binary.filename);
  for (const file of Object.keys(bindings)) {
    const after = readFileSync(join(source, file), "utf8");
    bindings[file]!.afterText = after;
    bindings[file]!.afterSha256 = hash(after);
  }
  const changed = git(source, "diff", "--name-only", "HEAD").trim().split("\n").filter(Boolean);
  assert.ok(
    changed.every((file) => Object.hasOwn(bindings, file)),
    "only exact generated bindings may change",
  );
  assert.equal(git(source, "ls-files", "--others", "--exclude-standard"), "");
  for (const [file, expected] of Object.entries(inputHashes))
    if (!Object.hasOwn(bindings, file))
      assert.equal(
        hash(readFileSync(join(source, file))),
        expected,
        `SDK/recipe source changed: ${file}`,
      );
  const patch = git(
    source,
    "diff",
    "--binary",
    "--full-index",
    "--no-ext-diff",
    "--no-textconv",
    "--no-renames",
    "--unified=3",
    "HEAD",
  );
  writeFileSync(join(output, "generated-bindings.diff"), patch);
  save(join(output, "source.json"), {
    source: configuration.source,
    tree: configuration.tree,
    workingDiff: hash(patch),
    producerNode: process.version,
  });
  save(join(output, "private-build.json"), {
    schema: "vize.private-linux-release-build.v1",
    sourceConfiguration: configuration,
    producerDriver: driver,
    recipe: PRIVATE_RELEASE_RECIPE,
    initialWorkingDiff: hash(""),
    workingDiff: hash(patch),
    toolchain,
    bindings,
    workingPatch: patch,
  });
  const { preparePublishManifest } = await import(
    pathToFileURL(join(source, "tools/support/release/smoke_release_install/prepare.ts")).href
  );
  const { identity, archiveIdentity } = await import(
    pathToFileURL(
      join(source, "tools/support/compat/content-mapper/direct-child-props-runtime-11809.ts"),
    ).href
  );
  const staging = join(source, "target", "private-release-mapper-packages");
  mkdirSync(join(source, "target"), { recursive: true });
  mkdirSync(staging);
  mkdirSync(join(output, "packs"));
  for (const kind of ["platform", "native", "cli"]) {
    const destination = join(staging, kind);
    mkdirSync(destination);
    if (kind === "platform") {
      copyFileSync(image, join(destination, basename(image)));
      save(join(destination, "package.json"), {
        name: "@vizejs/native-linux-x64-gnu",
        version: configuration.version,
        main: basename(image),
        files: [basename(image)],
        os: ["linux"],
        cpu: ["x64"],
        libc: ["glibc"],
      });
    } else {
      const original = join(source, "npm", kind);
      const manifest = json(join(original, "package.json"));
      copyFileSync(join(original, "package.json"), join(destination, "package.json"));
      for (const member of manifest.files) {
        safeMember(member);
        cpSync(join(original, member), join(destination, member), { recursive: true });
      }
      preparePublishManifest(destination);
    }
    const npm = realpathSync(
      join(dirname(process.execPath), "../lib/node_modules/npm/bin/npm-cli.js"),
    );
    run(
      `pack-${kind}`,
      process.execPath,
      [npm, "pack", "--ignore-scripts", "--json", "--pack-destination", join(output, "packs")],
      destination,
    );
    const [packed] = json(join(output, `pack-${kind}.stdout`));
    save(join(output, `archive-${kind}.json`), {
      name: packed.name,
      ...archiveIdentity(join(output, "packs", packed.filename), packed.integrity),
      manifest: identity(join(destination, "package.json")),
    });
  }
  assert.equal(
    git(
      source,
      "diff",
      "--binary",
      "--full-index",
      "--no-ext-diff",
      "--no-textconv",
      "--no-renames",
      "--unified=3",
      "HEAD",
    ),
    patch,
  );
  assert.equal(git(source, "ls-files", "--others", "--exclude-standard"), "");
  save(join(output, "complete.json"), {
    producerDriver: driver,
    source: configuration.source,
    tree: configuration.tree,
    scope:
      "Private release-profile package producer only; not performance/whole-source/publication qualification",
  });
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url)
  await main();
