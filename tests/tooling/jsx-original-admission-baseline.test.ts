import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import test from "node:test";
import {
  ORIGINAL_ADMISSION_PACKETS_SHA256,
  ORIGINAL_ADMISSION_RECEIPT_SHA256,
  authenticateOriginalAdmissionBaseline,
  loadOriginalAdmissionBaseline,
  originalAdmissionCases,
  validateOriginalAdmissionPackets,
} from "./support/jsx-original-admission-baseline.ts";

interface MutablePacket {
  id: string;
  source: string;
  sourceSha256: string;
  options: Record<string, unknown>;
  actual: Record<string, unknown>;
  ownKeys: string[];
  syntax: Record<string, unknown>;
}
const fixture = new URL(
  "../_fixtures/differential/jsx/original-admission-baseline-20261203/",
  import.meta.url,
);
const baseline = loadOriginalAdmissionBaseline();

/** Synthetic comparator controls; these are not candidate compiler captures. */
function candidates(): MutablePacket[] {
  return baseline.packets.map((packet) => {
    const actual: Record<string, unknown> = structuredClone(packet.actual);
    const syntax: Record<string, unknown> = {
      status: packet.syntax.status,
      signal: null,
      error: null,
    };
    if (
      packet.options.jsxCompat === "native" &&
      ["original-v-once-three-parameter-call", "disjoint-supported-and-error-roots"].includes(
        packet.id,
      )
    ) {
      actual.code = "";
      delete actual.map;
      syntax.status = 0;
    }
    if (packet.options.jsxCompat === "native" && packet.id === "original-call-without-v-once") {
      actual.code = "export const App = () => null;\n";
      actual.errors = [];
      actual.warnings = [];
      syntax.status = 0;
      if (packet.options.sourceMap) {
        const map = JSON.parse(packet.actual.map as string) as Record<string, unknown>;
        map.mappings = "AAAA";
        actual.map = JSON.stringify(map);
      }
    }
    return {
      id: packet.id,
      source: packet.source,
      sourceSha256: packet.sourceSha256,
      options: structuredClone(packet.options),
      actual,
      ownKeys: Object.keys(actual),
      syntax,
    };
  });
}
function rejectRow(index: number, mutate: (row: MutablePacket) => void): void {
  const rows = candidates();
  mutate(rows[index]!);
  assert.throws(
    () => validateOriginalAdmissionPackets(rows),
    (error: unknown) => {
      assert(error instanceof AggregateError);
      assert.equal(error.errors.length, 1);
      assert.match(String(error.errors[0]), new RegExp(`packet ${index} \\(`));
      return true;
    },
  );
}

// The expected partitions are declared independently of the comparator's policy.
const exact = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 14, 15, 18, 19];
const suppressed = [0, 1, 16, 17];
const promoted = [12, 13];

test("packet and receipt bytes authenticate the original physical source and all twenty inputs", () => {
  assert.equal(baseline.receipt.run, 46984215718);
  assert.equal(baseline.packets.length, 20);
  const inputs = originalAdmissionCases();
  assert.equal(inputs.length, 20);
  assert.equal(
    new Set(inputs.map((row) => `${row.id}/${row.options.jsxCompat}/${row.options.sourceMap}`))
      .size,
    20,
  );
  assert.equal(new Set(inputs.map((row) => row.source)).size, 5);
  assert.deepEqual(
    inputs.map((row) => Object.keys(row)),
    Array.from({ length: 20 }, () => ["id", "source", "sourceSha256", "options"]),
  );
  assert(Object.isFrozen(inputs));
  assert(Object.isFrozen(inputs[0]!.options));
  assert(Object.isFrozen(baseline.packets[0]!.actual));
  const packetBytes = readFileSync(new URL("packets.json", fixture));
  const receiptBytes = readFileSync(new URL("receipt.json", fixture));
  authenticateOriginalAdmissionBaseline(packetBytes, receiptBytes);
  assert.throws(
    () =>
      authenticateOriginalAdmissionBaseline(
        Buffer.concat([packetBytes, Buffer.from("\n")]),
        receiptBytes,
      ),
    /packet byte custody/,
  );
  assert.throws(
    () =>
      authenticateOriginalAdmissionBaseline(
        packetBytes,
        Buffer.concat([receiptBytes, Buffer.from("\n")]),
      ),
    /receipt byte custody/,
  );
});

test("synthetic positive controls cover fourteen exact, four suppressed and two promoted packets", () => {
  const rows = candidates();
  for (const index of promoted) {
    const checked = spawnSync(process.execPath, ["--check", "--input-type=module"], {
      input: rows[index]!.actual.code as string,
      encoding: "utf8",
      timeout: 10_000,
    });
    assert.equal(checked.status, 0, checked.stderr);
    assert.equal(checked.signal, null);
    assert.equal(checked.error, undefined);
  }
  const result = validateOriginalAdmissionPackets(rows);
  assert.deepEqual(
    [result.routes, result.exact, result.fatalSuppressed, result.promoted],
    [20, 14, 4, 2],
  );
  assert.equal(result.baselinePacketsSha256, ORIGINAL_ADMISSION_PACKETS_SHA256);
  assert.equal(result.baselineReceiptSha256, ORIGINAL_ADMISSION_RECEIPT_SHA256);
  assert.equal(result.runtimeSemanticsExecuted, false);
  assert.deepEqual(
    result.compared.filter((row) => row.policy === "exact").map((row) => row.index),
    exact,
  );
  assert.deepEqual(
    result.compared.filter((row) => row.policy === "fatal-suppressed").map((row) => row.index),
    suppressed,
  );
  assert.deepEqual(
    result.compared.filter((row) => row.policy === "promoted").map((row) => row.index),
    promoted,
  );
});

test("all fourteen exact packets reject every public facet and own-key drift", () => {
  for (const index of exact) {
    for (const [facet, value] of [
      ["code", "changed code"],
      ["errors", ["changed error"]],
      ["warnings", ["changed warning"]],
      ["scopedStyles", [{ css: "changed" }]],
      ["map", "changed map"],
    ] as const) {
      rejectRow(index, (row) => {
        row.actual[facet] = value;
        row.ownKeys = Object.keys(row.actual);
      });
    }
    rejectRow(index, (row) => {
      row.ownKeys.reverse();
    });
    rejectRow(index, (row) => {
      row.actual.extra = "unobserved";
      row.ownKeys = Object.keys(row.actual);
    });
  }
});

test("four fatal Native routes suppress only code and map while preserving all diagnostics and styles", () => {
  for (const index of suppressed) {
    rejectRow(index, (row) => {
      row.actual.code = baseline.packets[index]!.actual.code;
    });
    rejectRow(index, (row) => {
      row.actual.errors = [];
    });
    rejectRow(index, (row) => {
      row.actual.warnings = ["changed"];
    });
    rejectRow(index, (row) => {
      row.actual.scopedStyles = [{ css: "changed" }];
    });
    for (const map of [undefined, null, "retained fatal map"]) {
      rejectRow(index, (row) => {
        row.actual.map = map;
        row.ownKeys = Object.keys(row.actual);
      });
    }
  }
});

test("promotion cannot hide refusals, warnings, empty output, other facets or failed syntax", () => {
  for (const index of promoted) {
    for (const code of ["", "  \n\t"])
      rejectRow(index, (row) => {
        row.actual.code = code;
      });
    rejectRow(index, (row) => {
      row.actual.errors = baseline.packets[index]!.actual.errors;
    });
    rejectRow(index, (row) => {
      row.actual.warnings = ["warning"];
    });
    rejectRow(index, (row) => {
      row.actual.scopedStyles = [{ css: "lost style" }];
    });
    rejectRow(index, (row) => {
      row.actual.extra = true;
      row.ownKeys = Object.keys(row.actual);
    });
    rejectRow(index, (row) => {
      row.syntax.status = 1;
    });
    rejectRow(index, (row) => {
      row.syntax.signal = "SIGTERM";
    });
    rejectRow(index, (row) => {
      row.syntax.error = "spawn failed";
    });
    rejectRow(index, (row) => {
      row.ownKeys.reverse();
    });
  }
  rejectRow(12, (row) => {
    row.actual.map = undefined;
    row.ownKeys = Object.keys(row.actual);
  });
  rejectRow(13, (row) => {
    delete row.actual.map;
    row.ownKeys = Object.keys(row.actual);
  });
  rejectRow(13, (row) => {
    row.actual.map = null;
  });
  for (const [facet, value] of [
    ["sourcesContent", ["different authored source"]],
    ["sources", ["different.jsx"]],
    ["file", "different.jsx"],
    ["version", 2],
    ["extra", true],
    ["names", [42]],
    ["mappings", ""],
  ] as const) {
    rejectRow(13, (row) => {
      const map = JSON.parse(row.actual.map as string) as Record<string, unknown>;
      map[facet] = value;
      row.actual.map = JSON.stringify(map);
    });
  }
});

test("twenty-route cardinality, identity, source, options and order cannot be skipped or substituted", () => {
  const rows = candidates();
  assert.throws(() => validateOriginalAdmissionPackets(rows.slice(1)), /twenty/);
  assert.throws(() => validateOriginalAdmissionPackets([...rows, rows[0]]), /twenty/);
  assert.throws(() => validateOriginalAdmissionPackets([...rows].reverse()), AggregateError);
  for (let index = 0; index < 20; index++) {
    rejectRow(index, (row) => {
      row.id = "substituted";
    });
    rejectRow(index, (row) => {
      row.source += " ";
    });
    rejectRow(index, (row) => {
      row.sourceSha256 = "0".repeat(64);
    });
    rejectRow(index, (row) => {
      row.options.sourceMap = !row.options.sourceMap;
    });
    rejectRow(index, (row) => {
      row.options.extra = true;
    });
  }
  rows[1] = structuredClone(rows[0]!);
  assert.throws(() => validateOriginalAdmissionPackets(rows), AggregateError);
});

test("complete current own keys reject hidden or symbol facets and explicit undefined map", () => {
  rejectRow(4, (row) => {
    Object.defineProperty(row.actual, "hidden", { value: true });
  });
  rejectRow(4, (row) => {
    Object.defineProperty(row.actual, Symbol("hidden"), { value: true });
  });
  rejectRow(4, (row) => {
    row.actual.map = undefined;
    row.ownKeys = Object.keys(row.actual);
  });
});

test("comparison examines later rows after an earlier mismatch and ignores runner-specific stream paths", () => {
  const rows = candidates();
  for (const row of rows) row.syntax.stdout = { file: "/new/runner/raw.bin", bytes: 0 };
  validateOriginalAdmissionPackets(rows);
  for (const index of [0, 5, 12, 19]) rows[index]!.actual.warnings = ["drift"];
  assert.throws(
    () => validateOriginalAdmissionPackets(rows),
    (error: unknown) => {
      assert(error instanceof AggregateError);
      assert.equal(error.errors.length, 4);
      for (const [position, index] of [0, 5, 12, 19].entries())
        assert.match(String(error.errors[position]), new RegExp(`packet ${index} \\(`));
      return true;
    },
  );
});
