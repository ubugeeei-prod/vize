import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ARMS,
  ELF,
  INPUT,
  PIN,
  counterArgs,
  graphHeader,
  hash,
  runtimeEnv,
  validateArchive,
  validateArtifact,
  validateAttemptSet,
  validateManifest,
  validateNative,
  validateGraphs,
} from "./contract.mjs";
import { artifactBindings, bindProducer, bytesAt, runtimeBindings, sources } from "./custody.mjs";
const mode = process.argv[2];
assert(["prepare", "collect"].includes(mode));
const workspace = realpathSync(process.env.GITHUB_WORKSPACE),
  paths = Object.fromEntries(
    ["driver", "head", "base", "producer"].map((role) => [role, path.join(workspace, role)]),
  ),
  directory = path.join(workspace, "template-key-counter-forensics"),
  owner = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = path.join(directory, "manifest.json");
const save = () => writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
let manifest;
if (mode === "prepare") {
  assert(!existsSync(directory), "fresh evidence directory required");
  mkdirSync(directory);
  manifest = {
    schema: 1,
    purpose:
      "counter-only whole-process causal diagnosis; no rebuild, latency resampling or qualification credit",
    pin: PIN,
    driver_sha: process.env.DRIVER_SHA,
    started_at: new Date().toISOString(),
    phase: "prepared",
    qualified: false,
    plan: {
      arms: ARMS,
      native_processes: 2,
      complete_calls_per_successful_arm: 16,
      rows: 2048,
      scope: "single",
      lane: "template",
      allocator: "normal System",
    },
    commands: [],
    http: [],
    attempts: [],
    errors: [],
  };
  save();
} else {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.phase, "prepared");
  assert.deepEqual(manifest.pin, PIN);
  assert.equal(manifest.driver_sha, process.env.DRIVER_SHA);
}
function errorOf(error) {
  return { name: error.name, message: error.message, stack: error.stack };
}
function command(
  label,
  executable,
  args,
  { cwd = paths.head, env = process.env, timeout = 120000, required = true } = {},
) {
  assert.match(label, /^[a-z0-9-]+$/u);
  const stdout = path.join(directory, `${label}.stdout`),
    stderr = path.join(directory, `${label}.stderr`),
    out = openSync(stdout, "wx"),
    err = openSync(stderr, "wx");
  let result;
  const started_at = new Date().toISOString();
  try {
    result = spawnSync(executable, args, {
      cwd,
      env,
      stdio: ["ignore", out, err],
      timeout,
      killSignal: "SIGTERM",
    });
  } catch (error) {
    result = { status: null, signal: null, error };
  } finally {
    closeSync(out);
    closeSync(err);
  }
  const row = {
    label,
    executable,
    args,
    cwd,
    started_at,
    ended_at: new Date().toISOString(),
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    stdout: path.relative(directory, stdout),
    stderr: path.relative(directory, stderr),
    stdout_bytes: readFileSync(stdout).length,
    stdout_sha256: hash(readFileSync(stdout)),
    stderr_bytes: readFileSync(stderr).length,
    stderr_sha256: hash(readFileSync(stderr)),
  };
  manifest.commands.push(row);
  save();
  if (required) {
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    assert.equal(result.status, 0, `${label} failed; retained output is authoritative`);
  }
  return { ...row, stdout: readFileSync(stdout, "utf8"), stderr: readFileSync(stderr, "utf8") };
}
const output = (label, program, args, options) => command(label, program, args, options).stdout;
function physicalExecutable(file) {
  assert(lstatSync(file).isFile() || lstatSync(file).isSymbolicLink());
  const resolved = realpathSync(file);
  assert(lstatSync(resolved).isFile());
  const bytes = readFileSync(resolved);
  return { file, resolved, bytes: bytes.length, sha256: hash(bytes) };
}
async function request(url, headers = {}) {
  const response = await fetch(url, {
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(300000),
  });
  manifest.http.push({
    origin: new URL(url).origin,
    pathname: new URL(url).pathname,
    status: response.status,
    headers: Object.fromEntries(
      [...response.headers].filter(([key]) => !["location", "set-cookie"].includes(key)),
    ),
  });
  save();
  return response;
}
async function download() {
  const token = process.env.GH_TOKEN;
  assert(token, "actions:read artifact token required");
  const endpoint = `https://api.github.com/repos/${PIN.repository}/actions/artifacts/${PIN.artifact_id}`,
    headers = {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    };
  const response = await request(endpoint, headers),
    raw = await response.text();
  writeFileSync(path.join(directory, "artifact-metadata.json"), raw);
  assert.equal(response.status, 200);
  validateArtifact(JSON.parse(raw));
  let zip = await request(`${endpoint}/zip`, headers);
  for (let redirects = 0; [301, 302, 303, 307, 308].includes(zip.status); redirects++) {
    assert(redirects < 5);
    const next = new URL(zip.headers.get("location"));
    assert.equal(next.protocol, "https:");
    assert.equal(next.username, "");
    assert.equal(next.password, "");
    zip = await request(next.toString());
  }
  assert.equal(zip.status, 200);
  const archive = path.join(directory, "producer-artifact.zip"),
    file = openSync(archive, "wx");
  let bytes = 0;
  try {
    for await (const chunk of zip.body) {
      writeFileSync(file, chunk);
      bytes += chunk.length;
      assert(bytes <= PIN.zip_bytes, "oversized archive");
    }
  } finally {
    closeSync(file);
    manifest.download = {
      file: "producer-artifact.zip",
      bytes,
      sha256: hash(readFileSync(archive)),
    };
    save();
  }
  validateArchive(readFileSync(archive));
  const extracted = path.join(directory, "producer-artifact");
  command(
    "extract-artifact",
    "python3",
    [
      path.join(owner, "extract.py"),
      archive,
      extracted,
      path.join(directory, "zip-inventory.json"),
    ],
    { cwd: paths.driver },
  );
  return extracted;
}
function graphFiles(armDir) {
  return readdirSync(armDir)
    .filter((file) => file.startsWith("callgrind.out."))
    .sort();
}
function graphs(armDir) {
  const rows = [];
  for (const file of graphFiles(armDir)) {
    const full = path.join(armDir, file),
      bytes = bytesAt(armDir, file),
      row = { file: path.relative(directory, full), bytes: bytes.length, sha256: hash(bytes) };
    try {
      row.header = graphHeader(bytes.toString("utf8"));
    } catch (error) {
      row.error = errorOf(error);
    }
    rows.push(row);
  }
  return rows;
}
try {
  assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(process.env.HEAD_SHA, PIN.source.sha);
  assert.equal(process.env.BASE_SHA, PIN.base.sha);
  assert.equal(process.env.RUNNER_OS, "Linux");
  assert.equal(process.env.RUNNER_ARCH, "X64");
  assert.equal(process.env.RAYON_NUM_THREADS, "1");
  assert.equal(
    realpathSync(owner),
    path.join(paths.driver, "tools/benchmarks/observers/template_key_counters"),
  );
  if (mode === "prepare") {
    manifest.sources_before = sources(paths, process.env.DRIVER_SHA);
    output("libc-before-install", "getconf", ["GNU_LIBC_VERSION"]);
    output("libc-packages-before-install", "dpkg-query", ["-W", "libc6", "libc-bin"]);
    manifest.libc_before_install = [
      "/lib/x86_64-linux-gnu/libc.so.6",
      "/lib64/ld-linux-x86-64.so.2",
    ].map(physicalExecutable);
    save();
  } else {
    manifest.phase = "collecting";
    manifest.collection_started_at = new Date().toISOString();
    manifest.environment = runtimeEnv(process.env, "original", "RETAINED_INPUT");
    save();
    assert.deepEqual(sources(paths, process.env.DRIVER_SHA), manifest.sources_before);
    output("node-version", process.execPath, ["--version"]);
    output("cpu", "lscpu", []);
    output("kernel", "uname", ["-a"]);
    output("libc-version", "getconf", ["GNU_LIBC_VERSION"]);
    output("libc-packages", "dpkg-query", ["-W", "libc6", "libc-bin", "valgrind", "binutils"]);
    output("valgrind-version", "/usr/bin/valgrind", ["--version"]);
    output("valgrind-help", "/usr/bin/valgrind", ["--tool=callgrind", "--help"]);
    output("readelf-version", "/usr/bin/readelf", ["--version"]);
    output("objdump-version", "/usr/bin/objdump", ["--version"]);
    output("callgrind-annotate-version", "/usr/bin/callgrind_annotate", ["--version"]);
    manifest.tools = [
      "/usr/bin/valgrind",
      "/usr/bin/valgrind.bin",
      "/usr/libexec/valgrind/callgrind-amd64-linux",
      "/usr/libexec/valgrind/vgpreload_core-amd64-linux.so",
      "/usr/bin/callgrind_annotate",
      "/usr/bin/readelf",
      "/usr/bin/objdump",
      "/usr/bin/nm",
      "/lib/x86_64-linux-gnu/libc.so.6",
      "/lib64/ld-linux-x86-64.so.2",
    ].map(physicalExecutable);
    save();
    const artifact = await download();
    manifest.artifact_before = artifactBindings(artifact);
    const files = Object.fromEntries(
        Object.keys(PIN.entries).map((file) => [file, bytesAt(artifact, file)]),
      ),
      producer = JSON.parse(files["manifest.json"]);
    validateManifest(producer, files);
    bindProducer(producer, manifest.sources_before, paths);
    manifest.original_environment = producer.environment;
    manifest.original_normal_variant = producer.variants.normal;
    manifest.runtime_before = runtimeBindings(artifact);
    save();
    const elf = path.join(artifact, ELF),
      input = path.join(artifact, INPUT);
    for (const name of [
      ELF,
      INPUT,
      "normal/single-template-2048.original.packet",
      "normal/single-template-2048.selected.packet",
    ])
      chmodSync(path.join(artifact, name), name === ELF ? 0o555 : 0o444);
    assert(
      output("elf-headers", "/usr/bin/readelf", ["-hW", "-lW", "-dW", "-VW", "-nW", elf]).includes(
        producer.variants.normal.elf.build_id,
      ),
    );
    output("elf-symbols", "/usr/bin/readelf", ["-sW", elf]);
    output("elf-nm", "/usr/bin/nm", ["-n", "-S", elf]);
    output("elf-nm-demangled", "/usr/bin/nm", ["-n", "-S", "-C", elf]);
    output("elf-unwind", "/usr/bin/readelf", ["--debug-dump=frames", elf]);
    output("elf-actual-disassembly", "/usr/bin/objdump", ["-d", "-C", elf], { timeout: 300000 });
    manifest.scope =
      "Ir across the complete native process: runtime/linker/libtest, fixture I/O, registry construction, 16 complete lint calls and result/checker/source destruction; not the historical timed routine window. Every collected thread/part graph retained. No elapsed-time claim.";
    save();
    for (const arm of ARMS) {
      assert.deepEqual(sources(paths, process.env.DRIVER_SHA), manifest.sources_before);
      assert.deepEqual(runtimeBindings(artifact), manifest.runtime_before);
      const armDir = path.join(directory, arm);
      mkdirSync(armDir);
      const env = runtimeEnv(process.env, arm, input),
        attempt = {
          arm,
          invocations: 1,
          expected_calls: 16,
          positive_diagnostics_per_call: 16384,
          status: "starting",
          runtime: runtimeBindings(artifact),
          environment: env,
        };
      manifest.attempts.push(attempt);
      save();
      try {
        const raw = command(`counter-${arm}`, "/usr/bin/valgrind", counterArgs(elf, armDir), {
          env,
          required: false,
          timeout: 1500000,
        });
        attempt.exit = { status: raw.status, signal: raw.signal, error: raw.error };
        validateNative(raw, arm);
        attempt.native_test_passed = true;
        attempt.completed_calls = 16;
      } catch (error) {
        attempt.native_test_passed = false;
        attempt.error = errorOf(error);
      } finally {
        attempt.graphs = graphs(armDir);
        attempt.status = "retained";
        save();
      }
    }
    validateAttemptSet(manifest.attempts);
    for (const attempt of manifest.attempts) {
      attempt.whole_process_Ir = validateGraphs(attempt.graphs);
      for (const row of attempt.graphs) {
        for (const [label, args] of [
          ["self", ["--inclusive=no", "--tree=none"]],
          ["inclusive", ["--inclusive=yes", "--tree=both"]],
        ])
          command(
            `annotate-${attempt.arm}-${attempt.graphs.indexOf(row)}-${label}`,
            "/usr/bin/callgrind_annotate",
            ["--show=Ir", "--threshold=100", "--auto=no", ...args, path.join(directory, row.file)],
            { timeout: 300000 },
          );
      }
    }
    for (const attempt of manifest.attempts)
      assert(
        attempt.native_test_passed,
        `native ${attempt.arm} test failed; no complete-call credit`,
      );
    manifest.artifact_after = artifactBindings(artifact);
    assert.deepEqual(manifest.artifact_after, manifest.artifact_before);
    manifest.complete_native_calls = 32;
    manifest.qualified = false;
    manifest.phase = "complete-counter-diagnostic";
  }
} catch (error) {
  manifest.errors.push(errorOf(error));
  manifest.phase = "failed";
  process.exitCode = 1;
} finally {
  const artifact = path.join(directory, "producer-artifact");
  for (const [stage, guard] of [
    [
      "source",
      () => {
        manifest.sources_after = sources(paths, process.env.DRIVER_SHA);
        if (manifest.sources_before)
          assert.deepEqual(manifest.sources_after, manifest.sources_before);
      },
    ],
    [
      "artifact",
      () => {
        if (manifest.artifact_before) {
          manifest.artifact_finally = artifactBindings(artifact);
          assert.deepEqual(manifest.artifact_finally, manifest.artifact_before);
          validateArchive(readFileSync(path.join(directory, "producer-artifact.zip")));
        }
      },
    ],
    [
      "runtime",
      () => {
        if (manifest.runtime_before) {
          manifest.runtime_after = runtimeBindings(artifact);
          assert.deepEqual(manifest.runtime_after, manifest.runtime_before);
        }
      },
    ],
    [
      "tools",
      () => {
        if (manifest.tools) {
          manifest.tools_after = manifest.tools.map((row) => physicalExecutable(row.file));
          assert.deepEqual(manifest.tools_after, manifest.tools);
        }
      },
    ],
  ]) {
    try {
      guard();
    } catch (error) {
      manifest.errors.push({ stage: `finally-${stage}-custody`, ...errorOf(error) });
      manifest.phase = "failed";
      process.exitCode = 1;
    }
  }
  manifest.finished_at = new Date().toISOString();
  save();
}
