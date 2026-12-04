import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  PIN,
  ELF,
  INPUT,
  TEST,
  ARGV,
  counterArgs,
  hash,
  graphHeader,
  requireBytes,
  runtimeEnv,
  validateAnnotateVersion,
  validateArchive,
  validateArtifact,
  validateAttemptSet,
  validateGraphs,
  validateManifest,
  validateNative,
} from "./contract.mjs";
import { bytesAt, physical } from "./custody.mjs";
import { recordedCommand } from "./commands.mjs";
import { setTimeout as delay } from "node:timers/promises";
const clone = structuredClone;
const metadata = () => ({
  id: PIN.artifact_id,
  name: PIN.artifact_name,
  expired: false,
  size_in_bytes: PIN.zip_bytes,
  digest: `sha256:${PIN.zip_sha256}`,
  workflow_run: { id: PIN.run_id, head_sha: PIN.producer.sha },
});
const native = (arm) => ({
  status: 0,
  signal: null,
  error: null,
  stdout: `running 1 test\ntest ${TEST} ... ok\n\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 388 filtered out; finished in 1.00s\n`,
  stderr: `observation ${JSON.stringify({ kind: "memory", scope: "single", arm, lane: "template", rows: 2048, iterations: 16, source_bytes: PIN.entries[INPUT].bytes })}\n`,
});
const header = (thread = 1, Ir = "12345678901234567890") =>
  `version: 1\ncreator: callgrind\npid: 123\ncmd: /retained/${ELF} ${ARGV.join(" ")}\npart: 1\nthread: ${thread}\npositions: instr line\nevents: Ir\nsummary: ${Ir}\n`;
function fixture() {
  const source = "/recorded/head",
    target = "/recorded/target",
    artifact = {
      reason: "compiler-artifact",
      package_id: `path+file://${source}/crates/vize_patina#0.474.0`,
      manifest_path: `${source}/crates/vize_patina/Cargo.toml`,
      target: {
        name: "vize_patina",
        kind: ["lib"],
        src_path: `${source}/crates/vize_patina/src/lib.rs`,
      },
      profile: { test: true, opt_level: "3", debug_assertions: false, overflow_checks: false },
      features: [],
      fresh: false,
      executable: `${target}/release/deps/vize_patina-1234567890abcdef`,
      filenames: [`${target}/release/deps/vize_patina-1234567890abcdef`],
    },
    rustc =
      "     Running `rustc --crate-name vize_patina crates/vize_patina/src/lib.rs --test -C opt-level=3 -C lto=fat -C codegen-units=1`",
    value = {
      source_head: PIN.source.sha,
      source_base: PIN.base.sha,
      sources: Object.fromEntries(
        [
          ["driver", PIN.producer],
          ["head", PIN.source],
          ["base", PIN.base],
        ].map(([role, pin]) => [role, { commit: pin.sha, tree: pin.tree }]),
      ),
      variants: {
        normal: {
          elf: { retained: ELF, ...PIN.entries[ELF] },
          adapter:
            "crates/vize_patina/src/linter/tests/relief_parity/template_key/profile/normal.rs",
          adapter_sha256: "701b796dc0c48ff529ccb0b00cb7de135a2b957ffe2a2e7046ec8b12b263cd9d",
          cargo_artifact: artifact,
          rustc_command: rustc,
          inputs: [
            {
              label: "single-template-2048",
              source_bytes: PIN.entries[INPUT].bytes,
              source_sha256: PIN.entries[INPUT].sha256,
              complete_packet_bytes:
                PIN.entries["normal/single-template-2048.original.packet"].bytes,
              complete_packet_sha256:
                PIN.entries["normal/single-template-2048.original.packet"].sha256,
            },
          ],
        },
      },
    };
  const files = {
    "build-normal.stdout": Buffer.from(
      [artifact, { reason: "build-finished", success: true }].map(JSON.stringify).join("\n"),
    ),
    "build-normal.stderr": Buffer.from(rustc),
    "normal/single-template-2048.original.packet": Buffer.from("complete mocked control packet"),
    "normal/single-template-2048.selected.packet": Buffer.from("complete mocked control packet"),
  };
  return { value, files };
}
test("immutable artifact identity rejects source, digest, size, expiry and producer substitutions", () => {
  validateArtifact(metadata());
  for (const mutate of [
    (v) => v.id++,
    (v) => (v.name += "-other"),
    (v) => (v.expired = true),
    (v) => v.size_in_bytes--,
    (v) => (v.digest = "sha256:" + "0".repeat(64)),
    (v) => v.workflow_run.id++,
    (v) => (v.workflow_run.head_sha = PIN.source.sha),
  ]) {
    const value = metadata();
    mutate(value);
    assert.throws(() => validateArtifact(value));
  }
});
test("physical archive and entry bytes cannot be replaced by correctly named evidence", () => {
  assert.throws(() => validateArchive(Buffer.alloc(32)));
  assert.throws(() => validateArchive(Buffer.alloc(PIN.zip_bytes)));
  assert.throws(() => requireBytes(INPUT, Buffer.alloc(PIN.entries[INPUT].bytes)));
  assert.throws(() => requireBytes("unreviewed.elf", Buffer.alloc(0)));
});
test("normal retained ELF must match successful fresh release Cargo, source and adapter custody", () => {
  const good = fixture();
  validateManifest(good.value, good.files);
  for (const mutate of [
    (v) => (v.source_head = PIN.base.sha),
    (v) => (v.sources.head.tree = PIN.base.tree),
    (v) => (v.variants.normal.elf.sha256 = "0".repeat(64)),
    (v) => (v.variants.normal.adapter_sha256 = "0".repeat(64)),
    (v) => (v.variants.normal.cargo_artifact.fresh = true),
    (v) => (v.variants.normal.cargo_artifact.features = ["retained-tsrx"]),
    (v) => (v.variants.normal.cargo_artifact.profile.opt_level = "2"),
    (v) => (v.variants.normal.cargo_artifact.executable += "-substitution"),
    (v) => v.variants.normal.inputs[0].source_bytes--,
  ]) {
    const f = fixture();
    mutate(f.value);
    assert.throws(() => validateManifest(f.value, f.files));
  }
  for (const mutation of [
    (files) =>
      (files["build-normal.stdout"] = Buffer.from(
        files["build-normal.stdout"].toString().replace('"success":true', '"success":false'),
      )),
    (files) => (files["build-normal.stderr"] = Buffer.from("missing rustc recipe")),
    (files) =>
      (files["normal/single-template-2048.selected.packet"] = Buffer.from("partial packet")),
  ]) {
    const f = fixture();
    mutation(f.files);
    assert.throws(() => validateManifest(f.value, f.files));
  }
});
test("exact ignored memory test is the sole native argv and both arms share the wrapper", () => {
  assert.deepEqual(ARGV, [TEST, "--exact", "--ignored", "--nocapture", "--test-threads=1"]);
  const args = counterArgs("/retained/normal.elf", "/out/original");
  assert.deepEqual(args.slice(-6), ["/retained/normal.elf", ...ARGV]);
  assert(args.includes("--separate-threads=yes"));
  assert(args.includes("--collect-atstart=yes"));
  assert(
    !args.some((arg) =>
      /toggle|dump-before|dump-after|zero-before|instr-atstart=no|cache-sim=yes/u.test(arg),
    ),
  );
  assert.equal(args.filter((arg) => arg === TEST).length, 1);
});
test("runtime setup is explicit, credential-free, identical except arm, and rejects injection", () => {
  const input = {
      PATH: "/usr/bin",
      HOME: "/home/runner",
      RAYON_NUM_THREADS: "8",
      GH_TOKEN: "secret",
      ACTIONS_RUNTIME_TOKEN: "secret",
      GITHUB_ENV: "secret",
      TEMPLATE_KEY_EVIDENCE: "unreviewed",
    },
    a = runtimeEnv(input, "original", "/fixture"),
    b = runtimeEnv(input, "selected", "/fixture");
  assert.deepEqual({ ...a, TEMPLATE_KEY_ARM: "selected" }, b);
  assert.equal(a.RAYON_NUM_THREADS, "1");
  assert.equal(a.TEMPLATE_KEY_INPUT, "/fixture");
  assert.equal(a.TEMPLATE_KEY_SCOPE, "single");
  assert.equal(a.TEMPLATE_KEY_LANE, "template");
  for (const key of ["GH_TOKEN", "ACTIONS_RUNTIME_TOKEN", "GITHUB_ENV", "TEMPLATE_KEY_EVIDENCE"])
    assert(!Object.hasOwn(a, key));
  for (const key of [
    "VALGRIND_OPTS",
    "VALGRIND_LIB",
    "CALLGRIND_OPTS",
    "LD_PRELOAD",
    "LD_LIBRARY_PATH",
    "LD_AUDIT",
    "RUST_TEST_THREADS",
    "RUST_TEST_NOCAPTURE",
  ])
    assert.throws(() => runtimeEnv({ ...input, [key]: "override" }, "original", "/fixture"));
});
test("only a real single passing positive test with exactly16 calls receives complete-call credit", () => {
  for (const arm of ["original", "selected"]) validateNative(native(arm), arm);
  for (const mutate of [
    (v) => (v.status = 2),
    (v) => (v.signal = "SIGTERM"),
    (v) => (v.error = "ETIMEDOUT"),
    (v) => (v.stdout = v.stdout.replace(" ... ok", " ... FAILED")),
    (v) => (v.stderr = ""),
    (v) => (v.stderr += v.stderr),
    (v) => (v.stderr = v.stderr.replace('"iterations":16', '"iterations":15')),
    (v) => (v.stderr = v.stderr.replace('"rows":2048', '"rows":128')),
    (v) => (v.stderr = v.stderr.replace('"scope":"single"', '"scope":"default"')),
    (v) => (v.stderr = v.stderr.replace('"arm":"original"', '"arm":"selected"')),
    (v) => (v.stderr = v.stderr.replace('"source_bytes":651279', '"source_bytes":1')),
  ]) {
    const value = native("original");
    mutate(value);
    assert.throws(() => validateNative(value, "original"));
  }
});
test("exactly two fixed arm attempts are required; failure cannot become a favorable retry", () => {
  const good = [
    { arm: "original", invocations: 1 },
    { arm: "selected", invocations: 1 },
  ];
  validateAttemptSet(good);
  for (const value of [
    [],
    good.slice(1),
    [...good, good[0]],
    [good[1], good[0]],
    [good[0], good[0]],
    [{ arm: "original", invocations: 2 }, good[1]],
  ])
    assert.throws(() => validateAttemptSet(value));
});
test("graph headers fail closed on malformed events, missing threads, extra summaries or wrong test", () => {
  assert.equal(graphHeader(header()).Ir, "12345678901234567890");
  for (const value of [
    header().replace("events: Ir", "events: Ir Dr"),
    header().replace("thread: 1\n", ""),
    header() + "summary: 1\n",
    header().replace(TEST, "another_test"),
    header().replace(ELF, "substituted.elf"),
    header().replace("--test-threads=1", "--test-threads=1 extra_test"),
    header().replace("--exact", "--ignored-only"),
    header().replace("summary: 12345678901234567890", "summary: -1"),
  ])
    assert.throws(() => graphHeader(value));
});
test("all graph parts are summed exactly without IEEE rounding or duplicate scope credit", () => {
  const rows = [{ header: graphHeader(header()) }, { header: graphHeader(header(2, "17")) }];
  assert.equal(validateGraphs(rows), "12345678901234567907");
  for (const value of [
    [],
    [rows[0], rows[0]],
    [{ error: { message: "parse failed" } }],
    [{ header: graphHeader(header(1, "0")) }],
  ])
    assert.throws(() => validateGraphs(value));
});
test("physical files cannot be omitted or redirected even if git assume-unchanged hides mutation", () => {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "vize-counter-custody-")));
  const run = (args) => {
    const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  try {
    writeFileSync(path.join(root, "owner.rs"), "frozen source\n");
    run(["init", "-q"]);
    run(["add", "owner.rs"]);
    run([
      "-c",
      "user.name=Control fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "-qm",
      "control fixture",
    ]);
    physical(root, "owner.rs");
    run(["update-index", "--assume-unchanged", "owner.rs"]);
    writeFileSync(path.join(root, "owner.rs"), "modified source\n");
    assert.throws(() => physical(root, "owner.rs"));
    unlinkSync(path.join(root, "owner.rs"));
    assert.throws(() => bytesAt(root, "owner.rs"));
    writeFileSync(path.join(root, "other.rs"), "frozen source\n");
    symlinkSync(path.join(root, "other.rs"), path.join(root, "owner.rs"));
    assert.throws(() => physical(root, "owner.rs"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("ZIP extraction preserves CRC-checked files and rejects traversal/duplicate/symlink entries", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "vize-counter-zip-")),
    script = fileURLToPath(new URL("extract.py", import.meta.url));
  try {
    for (const kind of ["good", "traversal", "duplicate", "symlink", "corrupt"]) {
      const zip = path.join(root, `${kind}.zip`),
        dest = path.join(root, kind),
        inventory = path.join(root, `${kind}.json`);
      const create = spawnSync(
        "python3",
        [
          "-c",
          "import pathlib,sys,zipfile\np=pathlib.Path(sys.argv[1]);kind=sys.argv[2]\nwith zipfile.ZipFile(p,'w') as z:\n if kind=='symlink':\n  i=zipfile.ZipInfo('owner');i.create_system=3;i.external_attr=0o120777<<16;z.writestr(i,'/etc/passwd')\n else:\n  z.writestr('../escape' if kind=='traversal' else 'normal/source.vue',b'unique stored payload')\n  if kind=='duplicate':z.writestr('normal/source.vue',b'second')\nif kind=='corrupt':p.write_bytes(p.read_bytes().replace(b'unique stored payload',b'BROKEN stored payload',1))",
          zip,
          kind,
        ],
        { encoding: "utf8" },
      );
      assert.equal(create.status, 0, create.stderr);
      const extract = spawnSync("python3", [script, zip, dest, inventory], { encoding: "utf8" });
      if (kind === "good") {
        assert.equal(extract.status, 0, extract.stderr);
        assert.equal(
          readFileSync(path.join(dest, "normal/source.vue"), "utf8"),
          "unique stored payload",
        );
        assert.equal(JSON.parse(readFileSync(inventory))[0].bytes, 21);
      } else assert.notEqual(extract.status, 0, kind);
      assert(Array.isArray(JSON.parse(readFileSync(inventory))));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test(
  "append-only command starts retain exact argv/cwd before a hard-killed supervisor returns",
  { timeout: 10000 },
  async () => {
    const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "vize-counter-kill-"))),
      finished = path.join(root, "unrelated-child-finished"),
      childCode = `const fs = require("node:fs");fs.writeSync(1,"unrelated child stdout\\n");fs.writeSync(2,"unrelated child stderr\\n");process.kill(Number(process.env.CONTROLLER_PID),"SIGKILL");setTimeout(()=>fs.writeFileSync(${JSON.stringify(finished)},"finished"),25);`,
      argv = ["-e", childCode],
      source = `import { recordedCommand } from ${JSON.stringify(new URL("commands.mjs", import.meta.url).href)};recordedCommand(${JSON.stringify(root)},"hard-kill-control",process.execPath,${JSON.stringify(argv)},{cwd:${JSON.stringify(root)},env:{CONTROLLER_PID:String(process.pid)},timeout:5000});`,
      child = spawn(process.execPath, ["--input-type=module", "-e", source], { stdio: "ignore" });
    try {
      const exit = await new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", (status, signal) => resolve({ status, signal }));
      });
      assert.deepEqual(exit, { status: null, signal: "SIGKILL" });
      const deadline = Date.now() + 2000;
      while (!existsSync(finished) && Date.now() < deadline) await delay(10);
      assert(existsSync(finished), "the short unrelated child did not finish");
      const journal = readFileSync(path.join(root, "commands.jsonl"), "utf8"),
        rows = journal.trim().split("\n").map(JSON.parse);
      assert.equal(rows.length, 1, "hard-killed command must not invent an end receipt");
      assert.equal(rows[0].event, "start");
      assert.equal(rows[0].label, "hard-kill-control");
      assert.equal(rows[0].executable, process.execPath);
      assert.deepEqual(rows[0].args, argv);
      assert.equal(rows[0].cwd, root);
      assert.equal(rows[0].timeout_ms, 5000);
      assert.equal(rows[0].kill_signal, "SIGTERM");
      for (const field of ["status", "signal", "error", "ended_at", "completed_calls"])
        assert(!Object.hasOwn(rows[0], field));
      assert.match(
        readFileSync(path.join(root, rows[0].stdout), "utf8"),
        /unrelated child stdout/u,
      );
      assert.match(
        readFileSync(path.join(root, rows[0].stderr), "utf8"),
        /unrelated child stderr/u,
      );
      const final = recordedCommand(
        root,
        "separate-complete-control",
        process.execPath,
        ["-e", "process.exit(7)"],
        { cwd: root, env: {}, timeout: 5000 },
      );
      assert.equal(final.row.status, 7);
      const after = readFileSync(path.join(root, "commands.jsonl"), "utf8");
      assert(after.startsWith(journal), "existing start evidence was overwritten");
      assert.deepEqual(
        after
          .trim()
          .split("\n")
          .map(JSON.parse)
          .map((row) => row.event),
        ["start", "start", "end"],
      );
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      rmSync(root, { recursive: true, force: true });
    }
  },
);

test("ordinary command end records preserve real failure status and both complete raw streams", () => {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "vize-counter-end-")));
  try {
    const actual = recordedCommand(
        root,
        "failure-control",
        process.execPath,
        [
          "-e",
          "require('node:fs').writeSync(1,'stdout bytes');require('node:fs').writeSync(2,'stderr bytes');process.exit(7)",
        ],
        { cwd: root, env: {}, timeout: 5000 },
      ),
      rows = readFileSync(path.join(root, "commands.jsonl"), "utf8")
        .trim()
        .split("\n")
        .map(JSON.parse);
    assert.deepEqual(
      rows.map((row) => row.event),
      ["start", "end"],
    );
    assert.equal(rows[0].started_at, rows[1].started_at);
    assert.deepEqual(rows[0].args, rows[1].args);
    assert.equal(rows[0].cwd, rows[1].cwd);
    const { event, ...final } = rows[1];
    assert.equal(event, "end");
    assert.deepEqual(final, actual.row);
    assert.equal(final.status, 7);
    assert.equal(final.signal, null);
    assert.equal(final.error, null);
    assert.equal(actual.stdout, "stdout bytes");
    assert.equal(actual.stderr, "stderr bytes");
    assert.equal(final.stdout_bytes, 12);
    assert.equal(final.stderr_bytes, 12);
    assert.equal(final.stdout_sha256, hash(Buffer.from(actual.stdout)));
    assert.equal(final.stderr_sha256, hash(Buffer.from(actual.stderr)));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("file-only command results retain complete multi-chunk raw streams and native failure status", () => {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "vize-counter-file-only-")));
  try {
    for (const status of [0, 7]) {
      const actual = recordedCommand(
        root,
        `file-only-${status}`,
        process.execPath,
        [
          "-e",
          `require('node:fs').writeSync(1,Buffer.alloc(2*1024*1024+5,97));require('node:fs').writeSync(2,'complete stderr');process.exit(${status})`,
        ],
        { cwd: root, env: {}, timeout: 5000, readOutput: false },
      );
      assert.equal(actual.stdout, undefined);
      assert.equal(actual.stderr, undefined);
      assert.equal(actual.row.status, status);
      assert.equal(actual.row.signal, null);
      assert.equal(actual.row.error, null);
      for (const stream of ["stdout", "stderr"]) {
        const bytes = readFileSync(path.join(root, actual.row[stream]));
        assert.equal(actual.row[`${stream}_bytes`], bytes.length);
        assert.equal(actual.row[`${stream}_sha256`], hash(bytes));
      }
      assert.equal(actual.row.stdout_bytes, 2 * 1024 * 1024 + 5);
      assert.equal(actual.row.stderr_bytes, 15);
    }
    const rows = readFileSync(path.join(root, "commands.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.deepEqual(rows.map((row) => row.event), ["start", "end", "start", "end"]);
    assert.deepEqual(rows.filter((row) => row.event === "end").map((row) => row.status), [0, 7]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("only the exact matching annotate version metadata admits observed exit255 or zero", () => {
  const raw = {
    status: 255,
    signal: null,
    error: null,
    stdout: "",
    stderr: "callgrind_annotate-3.22.0\n",
  };
  const receipt = validateAnnotateVersion(raw, "valgrind-3.22.0\n");
  assert.deepEqual(receipt, {
    purpose: "metadata-only",
    version: "3.22.0",
    observed_exit_status: 255,
    native_execution: false,
  });
  assert.equal(raw.status, 255, "the observed nonzero status must remain raw evidence");
  assert.equal(
    validateAnnotateVersion({ ...raw, status: 0 }, "valgrind-3.22.0\n").observed_exit_status,
    0,
  );
  for (const changed of [
    { status: 1 },
    { status: null },
    { status: "255" },
    { signal: "SIGTERM" },
    { error: "ETIMEDOUT" },
    { stdout: raw.stderr },
    { stderr: "callgrind_annotate-3.23.0\n" },
    { stderr: raw.stderr + raw.stderr },
    { stderr: "unknown banner\n" },
    { stderr: "" },
  ])
    assert.throws(() => validateAnnotateVersion({ ...raw, ...changed }, "valgrind-3.22.0\n"));
  for (const version of ["valgrind-3.23.0\n", "valgrind-3.22.0", "", "unknown\n"])
    assert.throws(() => validateAnnotateVersion(raw, version));
});
