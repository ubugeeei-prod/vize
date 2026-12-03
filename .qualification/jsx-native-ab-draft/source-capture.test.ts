/** Finite fake processes only. No Cargo, NAPI, compiler, or native loader runs. */
import assert from "node:assert/strict";
import { execFileSync, type SpawnSyncReturns } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  prepareReleaseCapture,
  requestReleaseCaptureIfSelected,
  writeReleaseCaptureRequest,
  type PreparedReleaseCapture,
} from "../../npm/native/scripts/release-build-capture.mts";
import {
  finishCapturedReleaseBuild,
  releaseReportingSuffix,
  runCapturedReleaseBuild,
  type ReleaseBuildRunner,
} from "../../npm/native/scripts/release-build-observation.mts";
import {
  releaseCaptureRoot,
  releaseLocks,
  releaseOwners,
  releaseWrappers,
  releaseDigest,
} from "../../npm/native/scripts/release-build-source.mts";

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const context = { platform: "linux", arch: "x64", actions: "true", runId: "123" };
const token = "0123456789abcdef0123456789abcdef";
const nodeName = "vize-vitrine.linux-x64-gnu.node";
const releaseProfile = `[profile.release]\nopt-level = 3\nlto = "fat"\ncodegen-units = 1\npanic = "unwind"\ndebug = false\ndebug-assertions = false\noverflow-checks = false\nincremental = false\n`;
function write(file: string, value: string | Buffer) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, value);
}
function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), "vize-release-capture-fake-"));
  const source = path.join(root, "source"),
    native = path.join(source, "npm/native");
  mkdirSync(native, { recursive: true });
  const git = (...args: string[]) => execFileSync("git", args, { cwd: source, stdio: "pipe" });
  write(path.join(source, ".gitignore"), "node_modules/\n.artifacts/\n*.node\n");
  write(path.join(source, "Cargo.toml"), releaseProfile);
  for (const lock of [...releaseLocks, "pnpm-lock.yaml"])
    write(path.join(source, lock), `${lock}\n`);
  for (const owner of releaseOwners)
    write(path.join(source, owner), readFileSync(path.join(repository, owner)));
  for (const wrapper of releaseWrappers)
    write(
      path.join(native, wrapper),
      wrapper === "package.json"
        ? '{"name":"fake-native","private":true}\n'
        : `// fake ${wrapper}\n`,
    );
  for (const crate of ["vize_vitrine", "vize_glyph"])
    write(path.join(source, `crates/${crate}/src/lib.rs`), "// fake source identity only\n");
  write(path.join(source, "crates/vize_vitrine/Cargo.toml"), '[package]\nname = "vize_vitrine"\n');
  const provider = path.join(native, "node_modules/@napi-rs/cli");
  write(
    path.join(native, "node_modules/.bin/napi"),
    "#!/bin/sh\n# fake never-executed invocation wrapper\n",
  );
  write(
    path.join(provider, "package.json"),
    '{"name":"@napi-rs/cli","version":"3.10.12","main":"dist/cli.js"}\n',
  );
  for (const file of ["dist/cli.js", "src/api/build.ts", "src/commands/build.ts"])
    write(path.join(provider, file), `// fake provider bytes: ${file}\n`);
  git("init", "--quiet");
  git("add", ".");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--quiet",
    "-m",
    "test: freeze fake source",
  );
  const environment = Object.freeze({
    CARGO_TARGET_DIR: path.join(root, "empty-target"),
    VIZE_NATIVE_BUILD_TOKEN: token,
  });
  const output = path.join(native, ".artifacts/native");
  const args = [
    "exec",
    "napi",
    "build",
    "--platform",
    "--release",
    "--manifest-path",
    "../../crates/vize_vitrine/Cargo.toml",
    "-p",
    "vize_vitrine",
    "--features",
    "napi,legacy",
    "--output-dir",
    output,
    "--no-js",
  ];
  return {
    root,
    source,
    native,
    provider,
    environment,
    output,
    args,
    remove: () => rmSync(root, { recursive: true, force: true }),
  };
}
type Fixture = ReturnType<typeof fixture>;
function prepared(f: Fixture) {
  writeReleaseCaptureRequest(f.native, "base", f.environment, context);
  const capture = prepareReleaseCapture(f.native, true, f.environment, context);
  assert(capture);
  mkdirSync(f.output, { recursive: true });
  return capture;
}
function nativeBytes() {
  return Buffer.concat([
    Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
    Buffer.from(`FAKE-NEVER-LOADED:${token}`),
  ]);
}
function artifact(f: Fixture) {
  return {
    reason: "compiler-artifact",
    package_id: "fake-explicit-test-fixture",
    manifest_path: path.join(f.source, "crates/vize_vitrine/Cargo.toml"),
    target: {
      name: "vize_vitrine",
      kind: ["cdylib", "rlib"],
      crate_types: ["cdylib", "rlib"],
      src_path: path.join(f.source, "crates/vize_vitrine/src/lib.rs"),
    },
    profile: {
      opt_level: "3",
      debuginfo: 0,
      test: false,
      debug_assertions: false,
      overflow_checks: false,
    },
    features: ["default", "glyph", "legacy", "napi"],
    fresh: false,
    filenames: [
      path.join(
        f.environment.CARGO_TARGET_DIR,
        "x86_64-unknown-linux-gnu/release/libvize_vitrine.so",
      ),
    ],
  };
}
function result(status = 0): SpawnSyncReturns<Buffer> {
  return {
    pid: 0,
    output: [null, null, null],
    stdout: Buffer.alloc(0),
    stderr: Buffer.alloc(0),
    status,
    signal: null,
  };
}
function fakeRunner(
  f: Fixture,
  capture: PreparedReleaseCapture,
  settings: {
    stdout?: Buffer;
    status?: number;
    mismatch?: boolean;
    mutate?: () => void;
    thrown?: Error;
  } = {},
): ReleaseBuildRunner {
  return (command, args, options) => {
    assert.equal(command, "pnpm");
    assert.deepEqual(args, [...f.args, ...releaseReportingSuffix]);
    assert.equal(options.env, f.environment);
    assert.equal(options.cwd, f.native);
    assert(Array.isArray(options.stdio));
    assert.equal(options.stdio[0], "inherit");
    assert(typeof options.stdio[1] === "number");
    assert(typeof options.stdio[2] === "number");
    assert(!existsSync(path.join(capture.request.directory, "process.json")));
    const stdout =
      settings.stdout ??
      Buffer.from(JSON.stringify(artifact(f)) + '\n{"reason":"build-finished","success":true}\n');
    writeFileSync(options.stdio[1], stdout);
    writeFileSync(options.stdio[2], Buffer.from([0xff, 0x00, 0x61]));
    write(artifact(f).filenames[0]!, nativeBytes());
    write(
      path.join(f.output, nodeName),
      settings.mismatch ? Buffer.from("other attempted image") : nativeBytes(),
    );
    settings.mutate?.();
    if (settings.thrown) throw settings.thrown;
    return result(settings.status);
  };
}
function saved(capture: PreparedReleaseCapture, name: string) {
  return path.join(capture.request.directory, name);
}
function assertRetained(capture: PreparedReleaseCapture, expectedStatus: number | null) {
  const outcome = JSON.parse(readFileSync(saved(capture, "process.json"), "utf8"));
  assert.equal(outcome.status, expectedStatus);
  assert.deepEqual(
    readFileSync(saved(capture, "cargo.stderr.bin")),
    Buffer.from([0xff, 0x00, 0x61]),
  );
  assert.deepEqual(
    readFileSync(saved(capture, "attempted-native/cargo/libvize_vitrine.so")),
    nativeBytes(),
  );
  assert(existsSync(saved(capture, "after-cargo/files-before-source-validation.json")));
  assert(existsSync(saved(capture, "after-provider/provider.json")));
  assert(existsSync(saved(capture, "streams.json")));
  return outcome;
}

test("normal release without an explicit request is a side-effect-free false path", () => {
  const f = fixture();
  try {
    assert.equal(requestReleaseCaptureIfSelected(f.native, ["--release"]), false);
    assert.equal(prepareReleaseCapture(f.native, true, f.environment, context), null);
    assert(!existsSync(releaseCaptureRoot(f.native)));
    assert(!existsSync(f.environment.CARGO_TARGET_DIR));
  } finally {
    f.remove();
  }
});
test("the explicit role request binds clean source/provider and an unused target", () => {
  const f = fixture();
  try {
    assert.throws(() =>
      writeReleaseCaptureRequest(f.native, "base", f.environment, {
        ...context,
        actions: undefined,
      }),
    );
    assert.throws(() => writeReleaseCaptureRequest(f.native, "third", f.environment, context));
    mkdirSync(f.environment.CARGO_TARGET_DIR);
    assert.throws(() => writeReleaseCaptureRequest(f.native, "base", f.environment, context));
    rmSync(f.environment.CARGO_TARGET_DIR, { recursive: true });
    writeReleaseCaptureRequest(f.native, "base", f.environment, context);
    assert.throws(() => prepareReleaseCapture(f.native, false, f.environment, context));
    assert.throws(() => writeReleaseCaptureRequest(f.native, "base", f.environment, context));
  } finally {
    f.remove();
  }
});
test("fake success retains raw FDs, actual attempted images and the normal installed image", () => {
  const f = fixture();
  try {
    const capture = prepared(f);
    assert.equal(
      runCapturedReleaseBuild(capture, f.output, f.args, f.environment, fakeRunner(f, capture))
        .status,
      0,
    );
    const outcome = assertRetained(capture, 0);
    assert.deepEqual(outcome.ownerCommand, ["pnpm", ...f.args]);
    assert.deepEqual(outcome.actualCommand, ["pnpm", ...f.args, ...releaseReportingSuffix]);
    assert.deepEqual(outcome.environmentBefore, outcome.environmentAfter);
    assert(existsSync(saved(capture, "cargo-admission.json")));
    copyFileSync(path.join(f.output, nodeName), path.join(f.native, nodeName));
    finishCapturedReleaseBuild(capture);
    const receipt = JSON.parse(readFileSync(saved(capture, "build-receipt.json"), "utf8"));
    assert.equal(receipt.native.sha256, releaseDigest(nativeBytes()));
    assert.equal(receipt.wrappers.length, releaseWrappers.length);
    for (const wrapper of receipt.wrappers)
      assert.equal(releaseDigest(readFileSync(wrapper.retained)), wrapper.sha256);
  } finally {
    f.remove();
  }
});
test("nonzero direct status preserves undecodable raw bytes and both attempted images", () => {
  const f = fixture();
  try {
    const capture = prepared(f),
      raw = Buffer.from([0xff, 0x00, 0x7b]);
    assert.equal(
      runCapturedReleaseBuild(
        capture,
        f.output,
        f.args,
        f.environment,
        fakeRunner(f, capture, { status: 101, stdout: raw }),
      ).status,
      101,
    );
    assertRetained(capture, 101);
    assert.deepEqual(readFileSync(saved(capture, "cargo.stdout.bin")), raw);
    assert(!existsSync(saved(capture, "cargo-admission.json")));
  } finally {
    f.remove();
  }
});
test("successful child with invalid UTF-8 refuses only after original outcome and copies exist", () => {
  const f = fixture();
  try {
    const capture = prepared(f);
    assert.throws(() =>
      runCapturedReleaseBuild(
        capture,
        f.output,
        f.args,
        f.environment,
        fakeRunner(f, capture, { stdout: Buffer.from([0xff]) }),
      ),
    );
    assertRetained(capture, 0);
    assert(existsSync(saved(capture, "capture-refusal.json")));
    assert(!existsSync(saved(capture, "cargo-admission.json")));
  } finally {
    f.remove();
  }
});
test("different actual images both remain inspectable before refusal", () => {
  const f = fixture();
  try {
    const capture = prepared(f);
    assert.throws(() =>
      runCapturedReleaseBuild(
        capture,
        f.output,
        f.args,
        f.environment,
        fakeRunner(f, capture, { mismatch: true }),
      ),
    );
    assertRetained(capture, 0);
    assert.equal(
      readFileSync(saved(capture, `attempted-native/package/${nodeName}`), "utf8"),
      "other attempted image",
    );
  } finally {
    f.remove();
  }
});

test("unexpected platform images are copied before their extra output refuses admission", () => {
  const f = fixture();
  try {
    const capture = prepared(f);
    assert.throws(() =>
      runCapturedReleaseBuild(
        capture,
        f.output,
        f.args,
        f.environment,
        fakeRunner(f, capture, {
          mutate: () => write(path.join(f.output, "unexpected.node"), "fake unexpected output\n"),
        }),
      ),
    );
    assertRetained(capture, 0);
    assert.equal(
      readFileSync(saved(capture, "attempted-native/package/unexpected.node"), "utf8"),
      "fake unexpected output\n",
    );
    assert(!existsSync(saved(capture, "cargo-admission.json")));
  } finally {
    f.remove();
  }
});
for (const [name, alter] of [
  [
    "fresh artifact",
    (record: ReturnType<typeof artifact>) => {
      record.fresh = true;
    },
  ],
  [
    "nonoptimized artifact",
    (record: ReturnType<typeof artifact>) => {
      record.profile.opt_level = "0";
    },
  ],
  [
    "missing normal glyph feature",
    (record: ReturnType<typeof artifact>) => {
      record.features = ["legacy", "napi"];
    },
  ],
] as const)
  test(`${name} cannot receive release admission`, () => {
    const f = fixture();
    try {
      const capture = prepared(f),
        record = artifact(f);
      alter(record);
      assert.throws(() =>
        runCapturedReleaseBuild(
          capture,
          f.output,
          f.args,
          f.environment,
          fakeRunner(f, capture, {
            stdout: Buffer.from(
              JSON.stringify(record) + '\n{"reason":"build-finished","success":true}\n',
            ),
          }),
        ),
      );
      assertRetained(capture, 0);
      assert(!existsSync(saved(capture, "cargo-admission.json")));
    } finally {
      f.remove();
    }
  });
test("changed source retains all after-source bytes and the original status before refusal", () => {
  const f = fixture();
  try {
    const capture = prepared(f);
    assert.throws(() =>
      runCapturedReleaseBuild(
        capture,
        f.output,
        f.args,
        f.environment,
        fakeRunner(f, capture, {
          mutate: () => write(path.join(f.source, "Cargo.lock"), "changed lock\n"),
        }),
      ),
    );
    assertRetained(capture, 0);
    assert.equal(
      readFileSync(saved(capture, "after-cargo/source/Cargo.lock"), "utf8"),
      "changed lock\n",
    );
    assert(existsSync(saved(capture, "capture-errors.json")));
    assert(!existsSync(saved(capture, "cargo-admission.json")));
  } finally {
    f.remove();
  }
});
test("thrown process error preserves direct outcome and any already written attempted bytes", () => {
  const f = fixture();
  try {
    const capture = prepared(f),
      error = new Error("fake synchronous spawn failure");
    assert.throws(
      () =>
        runCapturedReleaseBuild(
          capture,
          f.output,
          f.args,
          f.environment,
          fakeRunner(f, capture, { thrown: error }),
        ),
      (observed) => observed === error,
    );
    const outcome = assertRetained(capture, null);
    assert.match(outcome.thrown, /fake synchronous spawn failure/u);
  } finally {
    f.remove();
  }
});

test("a zero status with contradictory signal cannot authorize normal installation", () => {
  const f = fixture();
  try {
    const capture = prepared(f),
      runner = fakeRunner(f, capture);
    const contradictory: ReleaseBuildRunner = (command, args, options) => ({
      ...runner(command, args, options),
      signal: "SIGTERM",
    });
    assert.throws(() =>
      runCapturedReleaseBuild(capture, f.output, f.args, f.environment, contradictory),
    );
    const outcome = assertRetained(capture, 0);
    assert.equal(outcome.signal, "SIGTERM");
    assert(!existsSync(saved(capture, "cargo-admission.json")));
  } finally {
    f.remove();
  }
});
test("provider bytes changed between request and build are retained and rejected before any process", () => {
  const f = fixture();
  try {
    writeReleaseCaptureRequest(f.native, "base", f.environment, context);
    write(path.join(f.provider, "src/api/build.ts"), "// changed provider\n");
    assert.throws(() => prepareReleaseCapture(f.native, true, f.environment, context));
    assert.equal(
      readFileSync(
        path.join(releaseCaptureRoot(f.native), "base/before-provider/provider/src/api/build.ts"),
        "utf8",
      ),
      "// changed provider\n",
    );
  } finally {
    f.remove();
  }
});

test("removing only the reviewed hook restores exact original normal owner bytes", () => {
  const frozen = readFileSync(
    path.join(repository, "tests/_fixtures/native-release-capture/build-local.before.mts.fixture"),
  );
  assert.equal(
    releaseDigest(frozen),
    "c99ffe185232ade03a59f4b18523de928b814b8998abdafcfe6082603bc4a526",
  );
  let source = readFileSync(path.join(repository, "npm/native/scripts/build-local.mts"), "utf8");
  for (const extension of [
    'import {\n  prepareReleaseCapture,\n  requestReleaseCaptureIfSelected,\n} from "./release-build-capture.mts";\n',
    'import {\n  finishCapturedReleaseBuild,\n  runCapturedReleaseBuild,\n} from "./release-build-observation.mts";\n',
    "if (requestReleaseCaptureIfSelected(packageDir, process.argv.slice(2))) process.exit(0);\n",
    "const releaseCapture = prepareReleaseCapture(packageDir, isRelease, buildEnvironment);\n",
    "\nif (releaseCapture) finishCapturedReleaseBuild(releaseCapture);\n",
  ]) {
    assert.equal(
      source.split(extension).length,
      2,
      "each reviewed extension must occur exactly once",
    );
    source = source.replace(extension, "");
  }
  const captureBranch = `const buildResult = releaseCapture
  ? runCapturedReleaseBuild(releaseCapture, outputDir, buildArgs, buildEnvironment)
  : spawnSync("pnpm", buildArgs, {
      cwd: packageDir,
      env: buildEnvironment,
      stdio: captureHistory ? ["inherit", "pipe", "pipe"] : "inherit",
      maxBuffer: 64 * 1024 * 1024,
    });`;
  const originalBranch = `const buildResult = spawnSync("pnpm", buildArgs, {
  cwd: packageDir,
  env: buildEnvironment,
  stdio: captureHistory ? ["inherit", "pipe", "pipe"] : "inherit",
  maxBuffer: 64 * 1024 * 1024,
});`;
  assert.equal(source.split(captureBranch).length, 2);
  source = source.replace(captureBranch, originalBranch);
  assert.deepEqual(
    Buffer.from(source),
    frozen,
    "exact original outer argv/features/profile/environment/installation must remain",
  );
});
