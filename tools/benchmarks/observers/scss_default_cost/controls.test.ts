import assert from "node:assert/strict";
import { test } from "node:test";
import { ids, inputs, records, verifyOptimizedRustc } from "./cost-protocol.ts";
import { judge, type Side } from "./judges.ts";

const root = "/source",
  target = "/evidence/target";
const name = "scss_default_cost",
  suffix = "-0123456789abcdef";
const source = `${root}/crates/vize_atelier_sfc/tests/${name}.rs`;
const compiler = "/toolchain/bin/rustc";
const features = ["default", "native", "original-scss-products"];
const output = `${target}/ci-opt/build/vize_atelier_sfc/${suffix.slice(1)}/out`;
const line = `Running \`CARGO_MANIFEST_DIR=${root}/crates/vize_atelier_sfc CARGO_MANIFEST_PATH=${root}/crates/vize_atelier_sfc/Cargo.toml ${compiler} --crate-name ${name} --edition=2024 ${source} --test -C opt-level=3 -C lto=thin -C codegen-units=16 -C extra-filename=${suffix} --out-dir ${output} ${features.map((feature) => `--cfg 'feature="${feature}"'`).join(" ")}\``;
const verify = (text: string, executable = `${output}/${name}${suffix}`) =>
  verifyOptimizedRustc(text, name, source, target, features, executable, compiler);

test("optimized owner binds the actual quoted compiler, source, profile and output", () => {
  assert.equal(verify(line).line, line);
  for (const changed of [
    line.replace("lto=thin", "lto=fat"),
    line.replace("codegen-units=16", "codegen-units=1"),
    line.replace("opt-level=3", "opt-level=0"),
    line.replace("--test", "--test -C debug-assertions=yes"),
    line.replace(output, "/foreign/out"),
    line.replace(compiler, `/wrapper ${compiler}`),
    line.replace(source, "/foreign/source.rs"),
    line + "\n" + line,
    line.replace("--out-dir", "-o /foreign/image --out-dir"),
    line.replace("original-scss-products", "native-scoped-scss"),
  ])
    assert.throws(() => verify(changed));
  assert.throws(() => verify(line, `${output}/foreign${suffix}`));
});

function envelope(mode: string, body: unknown[]): Buffer {
  return Buffer.from(
    [
      {
        event: "start",
        mode,
        allocator: "CountingAllocator<System>::system",
        rows: mode === "packet" ? 3 : 9,
      },
      ...body,
      { event: "complete", mode, rows: mode === "packet" ? 3 : 9 },
    ]
      .map((row) => JSON.stringify(row))
      .join("\n") + "\n",
  );
}
// Synthetic structural packets only; these are never product output oracles.
const packet = inputs.map((input) => {
  const snapshot = {
    css: "full",
    map: {
      version: 3,
      file: "default.scss",
      sources: ["default.scss"],
      sourcesContent: [input],
      names: [],
      mappings: "AAAA",
    },
    classes: ["a"],
    classesComplete: true,
    variables: [{ name: "v", value: "1", span: [0, 1] }],
    uses: [{ span: [1, 2], declaration: 0, first: [0, 1], last: [0, 1], after: null }],
    runs: [
      {
        selector: "a",
        selectorSpan: [2, 3],
        group: 0,
        declarations: [
          { name: "x", value: "1", nameSpan: [3, 4], valueSpan: [4, 5], valueOrigin: [4, 5] },
        ],
      },
    ],
  };
  return {
    event: "packet",
    input,
    source: input,
    packet: { separate: snapshot, joined: structuredClone(snapshot) },
  };
});
const alloc = ids.map((id) => ({ event: "alloc", id, calls: 2, peak: 16 }));
const ir = ids.map((id) => ({ event: "ir", id, instructions: 20 }));
const normal = ids.map((id) => ({
  event: "normal",
  id,
  ns: Array<number>(35).fill(20),
  warmup: 4,
  batch: 32,
}));
const side = (): Side => ({
  image: { sha256: "a".repeat(64), bytes: 100 },
  packet: structuredClone(packet),
  ir: [structuredClone(ir), structuredClone(ir), structuredClone(ir)],
  alloc: [structuredClone(alloc), structuredClone(alloc), structuredClone(alloc)],
  normal: structuredClone(normal),
  oldOwner: ["nested", "module", "many rules"].map((input) => ({
    input,
    separate: [20, 2, 16],
    joined: [20, 2, 16],
  })),
});
const population = () =>
  Object.fromEntries(["b", "h", "b-twin", "h-twin"].map((role) => [role, side()]));

test("whole packet and complete fixed population refuse truncation and false allocator", () => {
  assert.equal(records(envelope("packet", packet), "packet").length, 3);
  assert.equal(records(envelope("normal", normal), "normal").length, 9);
  assert.throws(() => records(envelope("alloc", alloc.slice(1)), "alloc"));
  assert.throws(() =>
    records(
      Buffer.from(envelope("alloc", alloc).toString().replace("<System>", "<MiMalloc>")),
      "alloc",
    ),
  );
  const changed = structuredClone(packet);
  changed[0]!.packet.joined.map.mappings = "AAAC";
  assert.throws(() => records(envelope("packet", changed), "packet"));
  assert.throws(() =>
    records(envelope("normal", [{ ...normal[0], ns: [20] }, ...normal.slice(1)]), "normal"),
  );
});

test("every independent cost, twin, whole packet and p95 regression holds", () => {
  assert.deepEqual(judge(population()), []);
  for (const kind of [
    "instructions",
    "calls",
    "peak",
    "p50",
    "p95",
    "packet",
    "image",
    "repeat",
    "old-owner",
  ]) {
    const all = population(),
      head = all.h!;
    if (kind === "instructions") for (const repeat of head.ir) repeat[0]!.instructions = 21;
    if (kind === "calls" || kind === "peak") for (const repeat of head.alloc) repeat[0]![kind] = 21;
    if (kind === "p50" || kind === "p95") {
      const row = head.normal[0]!;
      row.ns = Array<number>(35).fill(20);
      (row.ns as number[]).fill(21, kind === "p50" ? 4 : 33);
    }
    if (kind === "packet") head.packet[0]!.source = "foreign";
    if (kind === "image") head.image.sha256 = "b".repeat(64);
    if (kind === "repeat") head.ir[2]![0]!.instructions = 21;
    if (kind === "old-owner") head.oldOwner[0]!.joined[1] = 3;
    assert(judge(all).length > 0, kind);
  }
});

test("complete packet decoder refuses empty, null and identically partial snapshots", () => {
  for (const value of [
    {},
    null,
    { separate: undefined, joined: undefined },
    { separate: {}, joined: {} },
  ])
    assert.throws(() =>
      records(
        envelope(
          "packet",
          packet.map((row) => ({ ...row, packet: value })),
        ),
        "packet",
      ),
    );
  for (const field of Object.keys(packet[0]!.packet.separate)) {
    const rows = structuredClone(packet);
    Reflect.deleteProperty(rows[0]!.packet.separate, field);
    Reflect.deleteProperty(rows[0]!.packet.joined, field);
    assert.throws(() => records(envelope("packet", rows), "packet"), field);
  }
  for (const mutate of [
    (snapshot: (typeof packet)[number]["packet"]["separate"]) =>
      Reflect.deleteProperty(snapshot.map, "sourcesContent"),
    (snapshot: (typeof packet)[number]["packet"]["separate"]) => {
      snapshot.uses[0]!.declaration = 7;
    },
    (snapshot: (typeof packet)[number]["packet"]["separate"]) => {
      snapshot.uses[0]!.first = [2, 3];
    },
    (snapshot: (typeof packet)[number]["packet"]["separate"]) => {
      snapshot.runs[0]!.declarations[0]!.nameSpan = [0, 999];
    },
  ]) {
    const rows = structuredClone(packet);
    mutate(rows[0]!.packet.separate);
    mutate(rows[0]!.packet.joined);
    assert.throws(() => records(envelope("packet", rows), "packet"));
  }
});
