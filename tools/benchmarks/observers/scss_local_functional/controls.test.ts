// Synthetic custody/framing controls only. No Cargo, Vize, Sass or child process.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  Commands,
  commandLabel,
  nativeLabel,
  authenticateImage,
  hash,
  parseTestList,
  physical,
  readCargoMessages,
  requireExitKill,
  retainCargoExecutables,
  save,
  shellWords,
  successful,
  verifyRustc,
  type Image,
} from "./protocol.ts";
import {
  payloadInventory,
  pinFiles,
  retainedBytes,
  sceneNames,
  validateScenes,
} from "./custody.ts";
test("all nine authored native plans retain the strict command label contract", () => {
  const expected = [
    "minimal-scss-products-list",
    "minimal-scss-products-ordinary",
    "minimal-scss-local-variables-list",
    "minimal-scss-local-variables-ordinary",
    "scoped-scss-products-list",
    "scoped-scss-products-ordinary",
    "scoped-scss-local-variables-list",
    "scoped-scss-local-variables-ordinary",
  ];
  let index = 0;
  for (const role of ["minimal", "scoped"])
    for (const target of ["scss_products", "scss_local_variables"])
      for (const phase of ["list", "ordinary"] as const) {
        const label = nativeLabel(role, target, phase);
        assert.equal(label, expected[index++]);
        assert.equal(commandLabel(label), label);
      }
  assert.equal(index, 8);
  assert.equal(commandLabel("scoped-exact-ignored-exporter"), "scoped-exact-ignored-exporter");
  for (const label of ["minimal-scss_products-list", "spaces here", "../outside", ""])
    assert.throws(() => commandLabel(label));
  assert.throws(() => nativeLabel("unknown", "scss_products", "list"));
  assert.throws(() => nativeLabel("minimal", "foreign", "list"));
});
const fakeBackend = {
  python: "SYNTHETIC_PYTHON",
  strace: "NEVER_STRACE",
  helper: "SYNTHETIC_HELPER",
  bootId: "synthetic-boot",
  expectedIdentity: {},
  images: [],
};
function retiredFixture(configFile: string, supervisorPid: number) {
  const bytes = physical(configFile),
    config = JSON.parse(bytes.toString());
  save(config.receipt, {
    schema: 1,
    supervisorPid,
    tracerPid: 34567,
    allChildrenReaped: true,
    kernelEchild: true,
    timedOut: true,
    configSha256: hash(bytes),
    errors: [],
    tracerReturnCode: -15,
    waits: [{ pid: 34567, rawWaitStatus: 15, waitid: { pid: 34567, code: 2, status: 15 } }],
  });
}

function scratch(run: (root: string) => void): void {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "scss-custody-control-")));
  try {
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
const known = new Set(["owned 1.0.0"]);
const artifact = (file: string) => ({
  reason: "compiler-artifact",
  executable: file,
  target: { name: "scss_local_variables" },
});
function fakeElf(file: string, machine = 62): void {
  const bytes = Buffer.alloc(64);
  Buffer.from("7f454c460201", "hex").copy(bytes);
  bytes.writeUInt16LE(machine, 18);
  fs.writeFileSync(file, bytes, { mode: 0o755 });
}
for (const [name, text, pass] of [
  ["advertisement", "Usage\n  --kill-on-exit  kill tracees\n", true],
  ["missing", "Usage\n --follow-forks\n", false],
  ["decoy", "unsupported: --kill-on-exit\n", false],
  ["longer name", " --kill-on-exit-someday\n", false],
] as const)
  test("EXITKILL help " + name, () => {
    if (pass) requireExitKill(text);
    else assert.throws(() => requireExitKill(text));
  });

test("frozen Cargo verbose lines coexist with full JSON records", () => {
  const parsed = readCargoMessages(
    Buffer.from('[owned 1.0.0] actual bytes\n{"reason":"build-finished","success":true}\n'),
    known,
  );
  assert.deepEqual(parsed.refusals, []);
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.verbose.length, 1);
});
for (const raw of [
  "[foreign 1.0.0] bytes\n",
  "[owned 2.0.0] bytes\n",
  "{broken\n",
  "null\n",
  "[]\n",
  '{"reason":"new-reason"}\n',
  '{"reason":"compiler-artifact","executable":17}\n',
])
  test("unknown/malformed Cargo data refuses: " + raw.trim(), () =>
    assert.equal(readCargoMessages(Buffer.from(raw), known).refusals.length, 1),
  );

test("every safe image survives earlier and later malformed Cargo lines before metadata refusal", () =>
  scratch((root) => {
    const target = path.join(root, "target"),
      out = path.join(root, "images");
    fs.mkdirSync(target);
    fs.mkdirSync(out);
    const first = path.join(target, "first"),
      second = path.join(target, "second");
    fakeElf(first);
    fakeElf(second);
    const parsed = readCargoMessages(
      Buffer.from(
        "not JSON\n" +
          JSON.stringify(artifact(first)) +
          "\n{bad\n" +
          JSON.stringify(artifact(second)) +
          "\n",
      ),
      known,
    );
    const retained = retainCargoExecutables(parsed, target, out);
    assert.equal(retained.images.length, 2);
    assert.equal(parsed.refusals.length, 2);
    assert.deepEqual(retained.refusals, []);
    for (const image of retained.images) {
      authenticateImage(image);
      assert.deepEqual(physical(image.copy), physical(image.original));
    }
  }));
test("foreign, symlink and missing Cargo paths refuse without preventing later owned retention", () =>
  scratch((root) => {
    const target = path.join(root, "target"),
      out = path.join(root, "images");
    fs.mkdirSync(target);
    fs.mkdirSync(out);
    const foreign = path.join(root, "outside"),
      good = path.join(target, "good"),
      link = path.join(target, "link");
    fakeElf(foreign);
    fakeElf(good);
    fs.symlinkSync(good, link);
    const parsed = readCargoMessages(
      Buffer.from(
        [foreign, link, path.join(target, "missing"), good]
          .map((file) => JSON.stringify(artifact(file)))
          .join("\n"),
      ),
      known,
    );
    const retained = retainCargoExecutables(parsed, target, out);
    assert.equal(retained.refusals.length, 3);
    assert.equal(retained.images.length, 1);
  }));
test("bad machine bytes are retained before ELF qualification rejects", () =>
  scratch((root) => {
    const target = path.join(root, "target"),
      out = path.join(root, "images");
    fs.mkdirSync(target);
    fs.mkdirSync(out);
    const file = path.join(target, "image");
    fakeElf(file, 183);
    const image = retainCargoExecutables(
      readCargoMessages(Buffer.from(JSON.stringify(artifact(file))), known),
      target,
      out,
    ).images[0]!;
    retainedBytes([image]);
    assert.throws(() => authenticateImage(image));
    assert(fs.existsSync(image.copy));
  }));
test("retained bytes and final original bytes must both stay exact", () =>
  scratch((root) => {
    const file = path.join(root, "original"),
      copy = path.join(root, "copy");
    fakeElf(file);
    fs.copyFileSync(file, copy);
    const image: Image = {
      original: file,
      copy,
      bytes: 64,
      sha256: hash(physical(file)),
      artifact: {},
    };
    retainedBytes([image]);
    fs.writeFileSync(file, Buffer.alloc(64));
    assert.throws(() => retainedBytes([image]));
  }));
test("raw receipts never overwrite an existing packet", () =>
  scratch((root) => {
    const file = path.join(root, "receipt.json");
    save(file, { first: true });
    assert.throws(() => save(file, { second: true }));
    assert.deepEqual(JSON.parse(physical(file).toString()), { first: true });
  }));
test("full physical pins reject mutated and symlink source bytes", () =>
  scratch((root) => {
    const file = path.join(root, "source.ts"),
      bytes = "authored";
    fs.writeFileSync(file, bytes);
    const pins = [{ path: "source.ts", sha256: hash(bytes) }];
    pinFiles(root, pins);
    fs.writeFileSync(file, "changed");
    assert.throws(() => pinFiles(root, pins));
    fs.unlinkSync(file);
    fs.symlinkSync("other", file);
    fs.writeFileSync(path.join(root, "other"), bytes);
    assert.throws(() => pinFiles(root, pins));
  }));
test("provider whole payload includes hidden files and refuses an escaping symlink", () =>
  scratch((root) => {
    const pkg = path.join(root, "provider");
    fs.mkdirSync(pkg);
    fs.writeFileSync(path.join(pkg, ".manifest"), "bytes");
    assert.equal(payloadInventory(pkg)[0]!.path, ".manifest");
    fs.writeFileSync(path.join(root, "outside"), "bytes");
    fs.symlinkSync("../outside", path.join(pkg, "escape"));
    assert.throws(() => payloadInventory(pkg));
  }));

test("quoted rustc arguments preserve spaces, apostrophes and feature literal quotes", () => {
  assert.deepEqual(
    shellWords(
      "CARGO_MANIFEST_DIR='/tmp/space dir' '/tool/rustc' --cfg 'feature=\"native\"' 'can'\\''t'",
    ),
    ["CARGO_MANIFEST_DIR=/tmp/space dir", "/tool/rustc", "--cfg", 'feature="native"', "can't"],
  );
});
for (const raw of ["'unterminated", '"unterminated', "word\\", "rustc; injected", "$(injected)"])
  test("unquoted shell syntax refuses as data: " + raw, () => assert.throws(() => shellWords(raw)));
test("actual quoted rustc owner requires exact test source, target and ci codegen", () => {
  const source = "/tmp/source/crates/vize_atelier_sfc/tests/scss_local_variables.rs",
    target = "/tmp/target";
  const line =
    "     Running `CARGO_MANIFEST_DIR=/tmp/source/crates/vize_atelier_sfc /tool/rustc --crate-name scss_local_variables --test '" +
    source +
    "' --out-dir /tmp/target/ci/deps -C codegen-units=256`";
  verifyRustc(
    line,
    "scss_local_variables",
    source,
    target,
    [],
    target + "/ci/deps/scss_local_variables",
  );
  for (const changed of [
    line + "\n" + line,
    line.replace(source, source + ".foreign"),
    line.replace("ci/deps", "foreign/deps"),
    line.replace("codegen-units=256", "codegen-units=16"),
    line.replace(" --test ", " "),
  ])
    assert.throws(() =>
      verifyRustc(
        changed,
        "scss_local_variables",
        source,
        target,
        [],
        target + "/ci/deps/scss_local_variables",
      ),
    );
});

test("quoted rustc role features/checks reject missing, extra, duplicate and overridden compiler semantics", () => {
  const source = "/tmp/source/crates/vize_atelier_sfc/tests/scss_local_variables.rs",
    target = "/tmp/target";
  const line =
    " Running `/tool/rustc --crate-name scss_local_variables --test " +
    source +
    " --out-dir /tmp/target/ci/deps -C codegen-units=256 --cfg 'feature=\"default\"' --cfg 'feature=\"native\"' --cfg 'feature=\"original-scss-products\"'`";
  const expected = ["default", "native", "original-scss-products"];
  verifyRustc(
    line,
    "scss_local_variables",
    source,
    target,
    expected,
    target + "/ci/deps/scss_local_variables",
  );
  for (const changed of [
    line.replace(" --cfg 'feature=\"native\"'", ""),
    line.replace(/`$/, " --cfg 'feature=\"extra\"'`"),
    line.replace(/`$/, " --cfg 'feature=\"native\"'`"),
    line.replace(/`$/, " -C debug-assertions=off`"),
    line.replace(/`$/, " -Coverflow-checks=no`"),
    line.replace(/`$/, " -Copt-level=3`"),
  ])
    assert.throws(() =>
      verifyRustc(
        changed,
        "scss_local_variables",
        source,
        target,
        expected,
        target + "/ci/deps/scss_local_variables",
      ),
    );
});
test("libtest list keeps every registration and tolerates only its explicit count summary", () => {
  assert.deepEqual(parseTestList(Buffer.from("b: test\na: test\n\n2 tests, 0 benchmarks\n")), [
    "a",
    "b",
  ]);
  assert.throws(() => parseTestList(Buffer.from("a: test\nunknown packet\n")));
});
const cases = {
  comparisons: Array.from({ length: 15 }, (_, i) => ({
    id: "case" + i,
    body: ".a{color:red}",
    values: i < 12 ? ["red"] : null,
  })),
  edge: { id: "edge", body: ".a{color:red}" },
};
const scenes = () =>
  sceneNames(cases).map((name, i) => ({
    name,
    filename: name,
    trim: Boolean(i % 2),
    scopedScss: true,
    stylesOnly: true,
    source: `<template>雪😀</template>\r\n<style lang='scss'${i % 4 >= 2 ? " scoped" : ""}>\r\n.a{color:red}</style>`,
    css: "synthetic-only",
    cssMap: {},
  }));
test("all52 whole-scene registrations include exact source/offset/scoped/trim ownership", () =>
  validateScenes(scenes(), cases));
for (const [label, mutate] of [
  ["missing", (rows: ReturnType<typeof scenes>) => rows.pop()],
  ["reordered", (rows: ReturnType<typeof scenes>) => rows.reverse()],
  [
    "foreign source",
    (rows: ReturnType<typeof scenes>) => {
      rows[0]!.source += "foreign";
    },
  ],
  [
    "wrong trim",
    (rows: ReturnType<typeof scenes>) => {
      rows[0]!.trim = true;
    },
  ],
  [
    "lost map",
    (rows: ReturnType<typeof scenes>) => {
      Reflect.deleteProperty(rows[0]!, "cssMap");
    },
  ],
  [
    "extra packet field",
    (rows: ReturnType<typeof scenes>) => {
      Object.assign(rows[0]!, { invented: true });
    },
  ],
] as const)
  test("whole-scene custody refuses " + label, () => {
    const rows = scenes();
    mutate(rows);
    assert.throws(() => validateScenes(rows, cases));
  });

test("timeout retains starts/partial files and signals only its owned tracer Child", async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "scss-tracer-fake-")));
  try {
    const signals: string[] = [];
    let actual: unknown[] = [];
    const fake = ((...argv: unknown[]) => {
      actual = argv;
      const child = new EventEmitter() as EventEmitter & {
        pid: number;
        kill: (signal: string) => boolean;
      };
      child.pid = 12345;
      child.kill = (signal) => {
        signals.push(signal);
        queueMicrotask(() => {
          retiredFixture((actual[1] as string[])[2]!, child.pid);
          child.emit("close", 0, null);
        });
        return true;
      };
      return child;
    }) as unknown as typeof spawn;
    const commands = new Commands(root, 10_000, 20_000, fake);
    commands.backend = fakeBackend;
    const result = await commands.run("synthetic", "NEVER_EXECUTED", [], root, {}, 200);
    assert.equal(actual[0], "SYNTHETIC_PYTHON");
    assert.deepEqual((actual[1] as string[]).slice(0, 2), ["-I", "SYNTHETIC_HELPER"]);
    assert.deepEqual(signals, ["SIGTERM"]);
    assert(result.timedOut);
    assert.equal(result.status, null);
    assert.equal(result.supervisorStatus, 0);
    assert.equal(commands.quiescent, true);
    assert.throws(() => successful(result));
    assert(fs.existsSync(path.join(root, "001-synthetic.start.json")));
    assert(fs.existsSync(result.stdout));
    assert(fs.existsSync(path.join(root, "001-synthetic.end.json")));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

for (const code of ["ENOSPC", "EIO"])
  test("post-spawn persistence " + code + " retires/reaps child before propagating", async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "scss-receipt-failure-")));
    try {
      let reaped = false;
      const signals: string[] = [];
      const fake = ((_exe: string, argv: string[]) => {
        const child = new EventEmitter() as EventEmitter & {
          pid: number;
          kill: (signal: string) => boolean;
        };
        child.pid = 23456;
        child.kill = (signal) => {
          signals.push(signal);
          if (code === "ENOSPC" || signal === "SIGKILL")
            queueMicrotask(() => {
              retiredFixture(argv[2]!, child.pid);
              reaped = true;
              child.emit("close", 0, null);
            });
          return true;
        };
        return child;
      }) as unknown as typeof spawn;
      const error = Object.assign(new Error("injected spawn receipt failure"), { code });
      const persist: typeof save = (file, row) => {
        if (file.endsWith(".spawn.json")) throw error;
        save(file, row);
      };
      const commands = new Commands(root, 10_000, 20_000, fake, persist);
      commands.backend = fakeBackend;
      await assert.rejects(
        commands.run("persistence", "NEVER_EXECUTED", [], root, {}, 2_000),
        (actual) => {
          assert.equal(actual, error);
          assert(reaped);
          assert(commands.quiescent);
          return true;
        },
      );
      assert.deepEqual(signals, code === "EIO" ? ["SIGTERM", "SIGKILL"] : ["SIGTERM"]);
      assert(fs.existsSync(path.join(root, "001-persistence.start.json")));
      assert(fs.existsSync(path.join(root, "001-persistence.stdout.bin")));
      assert(
        !fs.existsSync(path.join(root, "001-persistence.end.json")),
        "failed persistence cannot invent a complete end packet",
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
