import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  cargoArtifacts, decodeTrackedFiles, executableArtifact, firstAllowedCpu,
  htmlMeasurement, median, pairedRatios, sha256, standaloneSlotSource, utf8Input,
} from "./patina-profile-support.ts";

test("Linux affinity selects the first allowed CPU, including ranges and sparse lists", () => {
  assert.equal(firstAllowedCpu("Name:\tnode\nCpus_allowed_list:\t2-5,8,10-12\nMems_allowed_list:\t0\n"), 2);
  assert.equal(firstAllowedCpu("Cpus_allowed_list:\t7\n"), 7);
  assert.equal(firstAllowedCpu("Cpus_allowed_list:\t0,8-9\n"), 0);
  for (const status of ["", "Cpus_allowed_list:\t\n", "Cpus_allowed_list:\t-1\n", "Cpus_allowed_list:\t1,\n", "Cpus_allowed_list:\tx\n", "Cpus_allowed_list:\t4-2\n", "Cpus_allowed_list:\t4,2\n"]) {
    assert.throws(() => firstAllowedCpu(status));
  }
});

test("paired medians retain order and reject missing or invalid samples", () => {
  assert.equal(median([9, 1, 4]), 4);
  assert.equal(median([9, 1, 5, 3]), 4);
  assert.deepEqual(pairedRatios([4, 2, 8], [2, 6, 8]), [0.5, 3, 1]);
  assert.equal(median(pairedRatios([4, 2, 8], [2, 6, 8])), 1);
  assert.throws(() => median([]));
  assert.throws(() => median([Number.NaN]));
  assert.throws(() => pairedRatios([1], []));
  assert.throws(() => pairedRatios([0], [1]));
  assert.throws(() => pairedRatios([1], [Number.NaN]));
});

test("the slot-heavy fixture preserves frozen source bytes and template braces", () => {
  const source = standaloneSlotSource();
  assert.equal(Buffer.byteLength(source), 5589);
  assert.equal(sha256(source), "db8aca43fefda4fb2a245368cbb0a2eb3eed9dac24599ea8d0e707178a3aa948");
  assert(source.includes('<slot :name="key0" v-bind="entry">{{ value0 }}</slot>'));
  assert(source.includes('<div v-pre><slot name="literal">{{ raw }}</slot></div>'));
});

test("git filenames use fatal UTF-8 decoding and preserve NUL framing and BOMs", () => {
  assert.deepEqual(decodeTrackedFiles(Buffer.from("a.html\0日本語.html\0")), ["a.html", "日本語.html", ""]);
  assert.deepEqual(decodeTrackedFiles(Buffer.from("\ufeffa.html\0")), ["\ufeffa.html", ""]);
  assert.throws(() => decodeTrackedFiles(Buffer.from([0xff, 0])));
});

test("only the frozen invalid UTF-8 fixture is outside the Rust string domain", () => {
  const valid = Buffer.from("\ufeff<main>日本語</main>");
  assert.deepEqual(utf8Input(valid, "valid.html"), { text: valid.toString("utf8") });
  const invalid = Buffer.concat([Buffer.from("<!doctype html>\n<html><body>"), Buffer.from([0xff]), Buffer.from("</body></html>\n")]);
  const path = "tests/_fixtures/differential/lint/oxlint-original-html-operation-7903/InvalidUtf8.html";
  assert.deepEqual(utf8Input(invalid, path), { decodeError: "'utf-8' codec can't decode byte 0xff in position 28: invalid start byte" });
  assert.throws(() => utf8Input(invalid, "unexpected.html"));
  assert.throws(() => utf8Input(Buffer.from([0xc0]), path));
});

test("Cargo artifact guards reject malformed metadata and ambiguous binaries", () => {
  const artifact = { reason: "compiler-artifact", target: { name: "observer", kind: ["bench"] }, executable: "/tmp/observer", features: ["default"], profile: { test: false, opt_level: "3" } };
  const parsed = cargoArtifacts(JSON.stringify({ reason: "build-finished", success: true }) + "\n" + JSON.stringify(artifact) + "\n");
  assert.equal(executableArtifact(parsed, "observer").executable, "/tmp/observer");
  assert.throws(() => cargoArtifacts(JSON.stringify({ ...artifact, features: [false] })));
  assert.throws(() => cargoArtifacts(JSON.stringify({ ...artifact, profile: "release" })));
  assert.throws(() => cargoArtifacts("{malformed JSON}"));
  assert.throws(() => executableArtifact([], "observer"));
  assert.throws(() => executableArtifact([...parsed, ...parsed], "observer"));
});

test("HTML report guards require complete packets and original sample counts", () => {
  const directory = mkdtempSync(join(tmpdir(), "patina-profile-report-"));
  const path = join(directory, "packet.json");
  const report = {
    files: 1, iterations: 1, samplesNs: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    packets: [{ path: "a.html", source: "<main/>", packet: "[]" }],
    perFile: [{ path: "a.html", iterations: 10, samplesNs: [1, 2, 3] }],
  };
  const read = (value: unknown): ReturnType<typeof htmlMeasurement> => {
    writeFileSync(path, JSON.stringify(value));
    return htmlMeasurement(path);
  };
  try {
    assert.equal(read(report).files, 1);
    assert.throws(() => read({ ...report, iterations: 0 }));
    assert.throws(() => read({ ...report, samplesNs: [] }));
    assert.throws(() => read({ ...report, packets: [] }));
    assert.throws(() => read({ ...report, packets: [{ path: "a.html", source: "<main/>" }] }));
    assert.throws(() => read({ ...report, perFile: [{ path: "a.html", iterations: 10, samplesNs: [1] }] }));
  } finally {
    rmSync(directory, { recursive: true });
  }
});
