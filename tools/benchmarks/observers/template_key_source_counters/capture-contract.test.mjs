import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  linkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  CAPTURE_ARGV,
  CAPTURE_CASES,
  CAPTURE_TEST,
  hash,
  validateCapture,
  validateCaptureWithBindingsForControls as check,
} from "./capture-contract.mjs";

// Every valid control uses tiny synthetic byte bindings. No native binary,
// historical large packet, artifact download, measurement or build is used.
function fixture(callback) {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "capture-controls-")));
  const cases = CAPTURE_CASES.map((row) => {
    const source = Buffer.from(`synthetic authored fixture ${row.label}\n`);
    const packet = Buffer.from(`complete synthetic independent oracle ${row.label}\n`);
    writeFileSync(path.join(root, `${row.label}.vue`), source);
    for (const side of ["original", "selected"])
      writeFileSync(path.join(root, `${row.label}.${side}.packet`), packet);
    return {
      ...row,
      source_bytes: source.length,
      source_sha256: hash(source),
      packet_bytes: packet.length,
      packet_sha256: hash(packet),
    };
  });
  const rows = cases.map((row) => ({
    kind: "capture",
    label: row.label,
    scope: row.scope,
    lane: row.lane,
    rows: row.rows,
    source_bytes: row.source_bytes,
    original_positive: row.positive,
    selected_positive: row.positive,
    complete_packet_bytes: row.packet_bytes,
    evidence_root: root,
  }));
  const raw = {
    status: 0,
    signal: null,
    error: null,
    stdout: `\nrunning 1 test\ntest ${CAPTURE_TEST} ... ok\n\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 4963 filtered out; finished in 0.10s\n\n`,
    stderr: "",
  };
  const sync = () => {
    raw.stderr = rows.map((row) => `observation ${JSON.stringify(row)}\n`).join("");
  };
  sync();
  try {
    callback({ root, cases, rows, raw, sync });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("fixed capture argv,12 labels and physically observed source/packet oracle bindings", () => {
  assert.deepEqual(CAPTURE_ARGV, [
    CAPTURE_TEST,
    "--exact",
    "--ignored",
    "--nocapture",
    "--test-threads=1",
  ]);
  assert.equal(CAPTURE_CASES.length, 12);
  assert.equal(new Set(CAPTURE_CASES.map((row) => row.label)).size, 12);
  const pin = JSON.parse(readFileSync(new URL("capture-bindings.json", import.meta.url)));
  assert.equal(pin.provenance.run, 47408358224);
  assert.equal(pin.provenance.artifact, 15882292692);
  assert.equal(pin.provenance.source.commit, "aa525c2ad5d8a45349406d3a095d542614254754");
  const large = CAPTURE_CASES.find((row) => row.label === "single-template-2048");
  assert.equal(large.source_bytes, 651279);
  assert.equal(
    large.source_sha256,
    "8d7fc8c0c0d8f7ae7bdbe72f1f3266ce77194c857dc0d21113776e1e9f0a5f8a",
  );
  assert.equal(large.packet_bytes, 4123265);
  assert.equal(
    large.packet_sha256,
    "bc8192f42207c8e538490c3af07d2d614254e84928b38add275dd23ea8e79532",
  );
  for (const row of CAPTURE_CASES) {
    assert.equal(row.positive, row.rows * 8);
    assert(Object.isFrozen(row));
    assert.match(row.source_sha256, /^[a-f0-9]{64}$/u);
    assert.match(row.packet_sha256, /^[a-f0-9]{64}$/u);
  }
  assert(Object.isFrozen(CAPTURE_CASES));
});

test("synthetic lower-level complete capture retains all36 physical file receipts", () =>
  fixture((f) => {
    const receipts = check(f.raw, f.root, f.cases);
    assert.equal(receipts.length, 12);
    for (const [index, row] of receipts.entries()) {
      assert.equal(row.label, f.cases[index].label);
      assert.deepEqual(row.original, row.selected);
      assert.equal(row.original.sha256, f.cases[index].packet_sha256);
      assert.equal(row.original.positive, f.cases[index].rows * 8);
    }
  }));

test("production entry rejects synthetic/override bindings and immutable exports cannot mutate", () =>
  fixture((f) => {
    assert.throws(() => validateCapture(f.raw, f.root));
    assert.throws(() => validateCapture(f.raw, f.root, f.cases));
    assert.throws(() => {
      CAPTURE_CASES[0].packet_sha256 = f.cases[0].packet_sha256;
    });
    assert.throws(() => {
      CAPTURE_CASES.push(f.cases[0]);
    });
    const before = process.env.TEMPLATE_KEY_CAPTURE_BINDINGS;
    process.env.TEMPLATE_KEY_CAPTURE_BINDINGS = JSON.stringify(f.cases);
    try {
      assert.throws(() => validateCapture(f.raw, f.root));
    } finally {
      if (before === undefined) delete process.env.TEMPLATE_KEY_CAPTURE_BINDINGS;
      else process.env.TEMPLATE_KEY_CAPTURE_BINDINGS = before;
    }
  }));

test("nonzero exit,signal,error,wrong/missing/partial/multiple test completion fail closed", () => {
  for (const mutate of [
    (f) => {
      f.raw.status = 1;
    },
    (f) => {
      f.raw.signal = "SIGKILL";
    },
    (f) => {
      f.raw.error = "ETIMEDOUT";
    },
    (f) => {
      f.raw.stdout = "";
    },
    (f) => {
      f.raw.stdout = f.raw.stdout.replace(CAPTURE_TEST, CAPTURE_TEST + "_other");
    },
    (f) => {
      f.raw.stdout = f.raw.stdout.replace(" ... ok", " ... FAILED");
    },
    (f) => {
      f.raw.stdout = f.raw.stdout.replace("1 passed", "0 passed");
    },
    (f) => {
      f.raw.stdout = f.raw.stdout.replace("0 ignored", "1 ignored");
    },
    (f) => {
      f.raw.stdout = f.raw.stdout.split("test result:")[0];
    },
    (f) => {
      f.raw.stdout += `test ${CAPTURE_TEST} ... ok\n`;
    },
  ])
    fixture((f) => {
      mutate(f);
      assert.throws(() => check(f.raw, f.root, f.cases));
    });
});

test("missing,duplicate,unexpected,reordered rows and partial/unexpected stderr fail", () => {
  for (const mutate of [
    (f) => f.rows.pop(),
    (f) => f.rows.push({ ...f.rows[0] }),
    (f) => {
      f.rows[1] = { ...f.rows[0] };
    },
    (f) => {
      [f.rows[0], f.rows[1]] = [f.rows[1], f.rows[0]];
    },
    (f) => {
      f.rows[0].label = "unexpected-template-1";
    },
    (f) => {
      f.rows[0].rows++;
    },
    (f) => {
      f.rows[0].source_bytes++;
    },
    (f) => {
      f.rows[0].scope = "default";
    },
    (f) => {
      f.rows[0].lane = "sfc";
    },
    (f) => {
      f.rows[0].original_positive = 0;
    },
    (f) => {
      f.rows[0].selected_positive--;
    },
    (f) => {
      f.rows[0].complete_packet_bytes--;
    },
    (f) => {
      f.rows[0].kind = "sample";
    },
    (f) => {
      f.rows[0].elapsed_ns = 1;
    },
    (f) => {
      delete f.rows[0].original_positive;
    },
  ])
    fixture((f) => {
      mutate(f);
      f.sync();
      assert.throws(() => check(f.raw, f.root, f.cases));
    });
  for (const mutate of [
    (f) => {
      f.raw.stderr = f.raw.stderr.trimEnd();
    },
    (f) => {
      f.raw.stderr += "unexpected stderr\n";
    },
    (f) => {
      f.raw.stderr = f.raw.stderr.slice(0, -8);
    },
  ])
    fixture((f) => {
      mutate(f);
      assert.throws(() => check(f.raw, f.root, f.cases));
    });
});

test("capture root,exact36-file census and physical authored-source hashes are mandatory", () => {
  for (const mutate of [
    (f) => {
      f.rows[0].evidence_root += "/redirect";
      f.sync();
    },
    (f) => unlinkSync(path.join(f.root, `${f.rows[0].label}.vue`)),
    (f) => unlinkSync(path.join(f.root, `${f.rows[0].label}.original.packet`)),
    (f) => unlinkSync(path.join(f.root, `${f.rows[0].label}.selected.packet`)),
    (f) => writeFileSync(path.join(f.root, "unreviewed.packet"), "extra"),
    (f) => writeFileSync(path.join(f.root, `${f.rows[0].label}.vue`), "wrong input"),
    (f) => {
      const file = path.join(f.root, `${f.rows[0].label}.vue`),
        bytes = readFileSync(file);
      bytes[0] ^= 1;
      writeFileSync(file, bytes);
    },
  ])
    fixture((f) => {
      mutate(f);
      assert.throws(() => check(f.raw, f.root, f.cases));
    });
});

test("full original packet hash forbids equal-but-wrong,truncated or substituted pairs", () => {
  for (const mutate of [
    (f) => writeFileSync(path.join(f.root, `${f.rows[0].label}.selected.packet`), "mismatch"),
    (f) => {
      for (const side of ["original", "selected"])
        writeFileSync(path.join(f.root, `${f.rows[0].label}.${side}.packet`), "partial");
      f.rows[0].complete_packet_bytes = 7;
      f.sync();
    },
    (f) => {
      for (const side of ["original", "selected"]) {
        const file = path.join(f.root, `${f.rows[0].label}.${side}.packet`),
          bytes = readFileSync(file);
        bytes[0] ^= 1;
        writeFileSync(file, bytes);
      }
    },
  ])
    fixture((f) => {
      mutate(f);
      assert.throws(() => check(f.raw, f.root, f.cases));
    });
});

test("symlinked files,hardlinked files,root and ancestor redirection cannot qualify", () =>
  fixture((f) => {
    const original = path.join(f.root, `${f.rows[0].label}.original.packet`);
    const selected = path.join(f.root, `${f.rows[0].label}.selected.packet`);
    const saved = readFileSync(selected);
    unlinkSync(selected);
    symlinkSync(original, selected);
    assert.throws(() => check(f.raw, f.root, f.cases));
    unlinkSync(selected);
    linkSync(original, selected);
    assert.throws(() => check(f.raw, f.root, f.cases));
    unlinkSync(selected);
    writeFileSync(selected, saved);
    const alias = f.root + "-alias";
    const ancestor = f.root + "-ancestor-alias";
    symlinkSync(f.root, alias);
    symlinkSync(path.dirname(f.root), ancestor);
    try {
      assert.throws(() => check(f.raw, alias, f.cases));
      assert.throws(() => check(f.raw, path.join(ancestor, path.basename(f.root)), f.cases));
    } finally {
      unlinkSync(alias);
      unlinkSync(ancestor);
    }
  }));

test("lower-level binding seam still rejects missing,duplicate,reordered or fake witness bindings", () => {
  for (const mutate of [
    (f) => f.cases.pop(),
    (f) => {
      f.cases[1] = f.cases[0];
    },
    (f) => {
      [f.cases[0], f.cases[1]] = [f.cases[1], f.cases[0]];
    },
    (f) => {
      f.cases[0].positive = 0;
    },
    (f) => {
      f.cases[0].packet_sha256 = "wrong";
    },
  ])
    fixture((f) => {
      mutate(f);
      assert.throws(() => check(f.raw, f.root, f.cases));
    });
});
