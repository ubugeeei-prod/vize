import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  Commands,
  authenticateImage,
  hash,
  physical,
  save,
  successful,
  type Image,
} from "../scss_local_functional/protocol.ts";
import { ids, records } from "./cost-protocol.ts";
import {
  authenticateTools,
  bindDump,
  directExecution,
  interpretedExecution,
  type Tool,
} from "./execution-proof.ts";
import type { Side } from "./judges.ts";

type InstructionLib = {
  LIBC_DISPATCH: string;
  parseIdentities(stderr: string): Map<string, unknown>;
  parseCallgrind(raw: string): { bench_id: string; instructions: number } | null;
};
const testArgs = [
  "--exact",
  "observe_default_scss_cost",
  "--ignored",
  "--test-threads=1",
  "--nocapture",
];
function testResult(stdout: Buffer, filtered = 0): void {
  const rows = stdout
    .toString()
    .split("\n")
    .filter((line) => line.startsWith("test result:"));
  assert.equal(rows.length, 1);
  assert.match(
    rows[0]!,
    new RegExp(
      `^test result: ok\\. 1 passed; 0 failed; 0 ignored; 0 measured; ${filtered} filtered out;`,
    ),
  );
}
export async function observeSide(
  commands: Commands,
  role: string,
  source: string,
  active: string,
  roleOut: string,
  images: Image[],
  valgrind: string,
  engines: Tool[],
  inputPins: { id: string; body: string; sha256: string }[],
  instructionLib: InstructionLib,
  errors: string[],
): Promise<Side> {
  const image = images.find(
    (image) => (image.artifact.target as { name: string }).name === "scss_default_cost",
  )!;
  const binary = path.join(active, "probe");
  assert(!fs.existsSync(binary));
  fs.copyFileSync(image.copy, binary, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(binary, 0o755);
  assert.equal(hash(physical(binary)), image.sha256);
  const side: Side = {
    image: { sha256: image.sha256, bytes: image.bytes },
    packet: [],
    ir: [],
    alloc: [],
    normal: [],
    oldOwner: [],
  };
  for (const [mode, repeat] of [
    ["packet", 1],
    ["ir", 1],
    ["ir", 2],
    ["ir", 3],
    ["alloc", 1],
    ["alloc", 2],
    ["alloc", 3],
    ["normal", 1],
  ] as const) {
    authenticateImage(image);
    assert.equal(hash(physical(binary)), image.sha256);
    const packet = path.join(active, "records.jsonl");
    assert(!fs.existsSync(packet));
    const runEnv: NodeJS.ProcessEnv = {
      PATH: "/usr/bin:/bin",
      LANG: "C",
      LC_ALL: "C",
      VIZE_SCSS_DEFAULT_MODE: mode,
      VIZE_SCSS_DEFAULT_OUTPUT: packet,
      ...(mode === "ir"
        ? { VIZE_INSTRUCTION_COUNTS: "1", GLIBC_TUNABLES: instructionLib.LIBC_DISPATCH }
        : {}),
    };
    const args =
      mode === "ir"
        ? [
            "--tool=callgrind",
            "--instr-atstart=no",
            "--cache-sim=no",
            "--branch-sim=no",
            "--callgrind-out-file=" + path.join(active, "counts.callgrind"),
            "--error-exitcode=97",
            binary,
            ...testArgs,
          ]
        : testArgs;
    const result = await commands.run(
      `${role}-${mode}-${repeat}`,
      mode === "ir" ? valgrind : binary,
      args,
      source,
      runEnv,
      mode === "ir" ? 5 * 60_000 : 120_000,
      { native: true },
    );
    const rawOut = path.join(roleOut, `${mode}-${repeat}`);
    fs.mkdirSync(rawOut);
    // Copy partial packet/dumps before any product/verdict/parser assertion.
    for (const entry of fs.readdirSync(active))
      if (entry !== "probe")
        fs.copyFileSync(
          path.join(active, entry),
          path.join(rawOut, entry),
          fs.constants.COPYFILE_EXCL,
        );
    save(path.join(rawOut, "result.json"), result);
    const post = physical(binary);
    save(path.join(rawOut, "active-image-after.json"), { bytes: post.length, sha256: hash(post) });
    if (hash(post) !== image.sha256)
      fs.copyFileSync(
        binary,
        path.join(rawOut, "unexpected-image-after.elf"),
        fs.constants.COPYFILE_EXCL,
      );
    assert.equal(hash(post), image.sha256);
    authenticateTools(engines);
    const trace = physical(result.trace).toString();
    const execution =
      mode === "ir"
        ? interpretedExecution(
            trace,
            engines.find((tool) => path.basename(tool.path) === "callgrind-amd64-linux")!.path,
            binary,
            testArgs,
          )
        : directExecution(trace, binary, testArgs);
    save(path.join(rawOut, "actual-execution.json"), {
      interpretation: mode === "ir",
      sourceImageSha256: image.sha256,
      execution,
      launcher: mode === "ir" ? directExecution(trace, valgrind, args) : null,
      valgrindBinary:
        mode === "ir"
          ? interpretedExecution(
              trace,
              engines.find((tool) => path.basename(tool.path) === "valgrind.bin")!.path,
              binary,
              testArgs,
            )
          : null,
    });
    successful(result);
    testResult(physical(result.stdout));
    const body = records(physical(packet), mode);
    if (mode === "packet") {
      for (const [i, row] of body.entries()) {
        assert.equal(row.input, inputPins[i]!.id);
        assert.equal(row.source, inputPins[i]!.body);
        assert.equal(hash(row.source as string), inputPins[i]!.sha256);
      }
      side.packet = body;
    } else if (mode === "ir") {
      const stderr = physical(result.stderr).toString();
      const setup = [...stderr.matchAll(/^VIZE_INSTRUCTION_ALLOCATOR (.+)$/gm)];
      assert.equal(setup.length, 1);
      assert.deepEqual(JSON.parse(setup[0]![1]!), { preinitialized_bytes: 67108864 });
      const identities = instructionLib.parseIdentities(stderr) as Map<string, unknown>;
      assert.deepEqual([...identities.keys()], ids);
      const dumps = new Map<string, number>();
      for (const file of fs
        .readdirSync(rawOut)
        .filter((name) => /^counts\.callgrind(?:\.\d+)?$/.test(name))) {
        bindDump(physical(path.join(rawOut, file)).toString(), execution, binary, testArgs);
        const dump = instructionLib.parseCallgrind(
          physical(path.join(rawOut, file)).toString(),
        ) as {
          bench_id: string;
          instructions: number;
        } | null;
        if (dump) {
          assert(!dumps.has(dump.bench_id));
          dumps.set(dump.bench_id, dump.instructions);
        }
      }
      assert.deepEqual([...dumps.keys()].sort(), [...ids].sort());
      side.ir.push(body.map((row) => ({ ...row, instructions: dumps.get(row.id as string)! })));
    } else if (mode === "alloc") side.alloc.push(body);
    else side.normal = body;
    save(path.join(rawOut, "decoded.json"), body);
    for (const entry of fs.readdirSync(active))
      if (entry !== "probe") fs.unlinkSync(path.join(active, entry));
    authenticateImage(image);
  }
  // The original owner stays source-byte-exact and runs once per fresh image.
  const original = images.find(
    (image) => (image.artifact.target as { name: string }).name === "scss_products",
  )!;
  authenticateImage(original);
  const result = await commands.run(
    `${role}-unchanged-profile`,
    original.copy,
    [
      "--exact",
      "observed_scss::profile::one_structure_serves_css_classes_and_definition_queries",
      "--ignored",
      "--test-threads=1",
      "--nocapture",
    ],
    source,
    { PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C" },
    120_000,
    { native: true },
  );
  save(path.join(roleOut, "original-owner-result.json"), result);
  authenticateImage(original);
  save(
    path.join(roleOut, "original-owner-execution.json"),
    directExecution(physical(result.trace).toString(), original.copy, [
      "--exact",
      "observed_scss::profile::one_structure_serves_css_classes_and_definition_queries",
      "--ignored",
      "--test-threads=1",
      "--nocapture",
    ]),
  );
  side.oldOwner = [
    ...physical(result.stderr)
      .toString()
      .matchAll(
        /^scss_structure case=(nested|module|many rules) ns=(\d+)\/(\d+) calls=(\d+)\/(\d+) peak=(\d+)\/(\d+)$/gm,
      ),
  ].map((row) => ({
    input: row[1]!,
    separate: [Number(row[2]), Number(row[4]), Number(row[6])],
    joined: [Number(row[3]), Number(row[5]), Number(row[7])],
  }));
  if (result.timedOut || result.error || result.signal) successful(result);
  if (result.status !== 0)
    errors.push(`${role} unchanged original owner failed (all raw retained)`);
  else testResult(physical(result.stdout), 4);
  save(path.join(roleOut, "side.json"), side);
  return side;
}
