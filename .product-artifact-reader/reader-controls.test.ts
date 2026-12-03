import assert from "node:assert/strict";
import fs, { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { ZipWriter } from "../tools/support/compat/github/artifact-payload-zip.ts";
import { Budget, hash, json, limits, MiB, remaining, writeFd } from "./state.ts";
import { checkedZip, compareArchivedText, inspectArchive, stageElf } from "./archive.ts";
import { inspectText, textLayout } from "./elf.ts";
import { correctness, checkCorrectnessCustody } from "./correctness.ts";
import { fatalContext, normalArgs } from "./codegen.ts";
import { download, requestJSON } from "./transport.ts";
import { metadata, policies, repository, repositoryId, workflowId } from "./policy.ts";
import { custodyFixture, elfFixture, tarFixture, wideElfFixture } from "./fixtures.ts";
import { controlNames, requireControls } from "./verify-controls.ts";
import {
  ABSOLUTE_CONTROL_NAMES,
  verifyAbsoluteControls,
} from "../.qualification/formatter-audit/verify-absolute-controls.ts";
process.env.PRODUCT_ARTIFACT_READER_DEADLINE_MS = String(Date.now() + 10 * 60_000);
async function temp<T>(run: (root: string) => Promise<T> | T): Promise<T> {
  const root = mkdtempSync(join(tmpdir(), "product-artifact-control-"));
  try {
    return await run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
async function zip(path: string, body: Buffer, names = ["product-diagnostic.tgz"]) {
  const writer = new ZipWriter(path, true);
  for (const name of names) await writer.add(name, body);
  writer.close();
}

test("artifact reader hashes all payloads before staging one actual inert ELF", async () =>
  temp(async (root) => {
    const input = join(root, "input.zip"),
      body = elfFixture(),
      raw = Buffer.from("whole 🌸 bytes\n"),
      tar = tarFixture([
        { name: "evidence/", body: Buffer.alloc(0), type: "5" },
        { name: "evidence/elf/fixture", body },
        { name: "evidence/raw.stdout", body: raw },
      ]);
    await zip(input, tar);
    const entry = checkedZip(input),
      out = join(root, "out"),
      budget = new Budget();
    const members = await inspectArchive(input, entry, out, budget);
    assert.equal(members.size, 3);
    assert.equal(members.get("evidence/raw.stdout")!.sha256, hash(raw));
    const elf = members.get("evidence/elf/fixture")!;
    assert.equal(elf.sha256, hash(body));
    const staged = join(root, "one-elf");
    await stageElf(input, entry, elf, staged, budget);
    assert.deepEqual(readFileSync(staged), body);
    assert.equal(budget.totals.elf, body.length);
    assert.equal(textLayout(staged).address, 4224);
    await assert.rejects(
      stageElf(input, entry, elf, join(root, "second-elf"), budget),
      /only one staged ELF/,
    );
  }));

test("artifact ZIP names duplicate directories trailing bytes and CRC substitutions refuse", async () =>
  temp(async (root) => {
    for (const [index, names] of [["wrong.tgz"], ["product-diagnostic.tgz", "extra"]].entries()) {
      const p = join(root, `bad-${index}.zip`);
      await zip(p, Buffer.from("body"), names);
      assert.throws(() => checkedZip(p));
    }
    const p = join(root, "valid.zip");
    await zip(p, tarFixture([{ name: "evidence/a", body: Buffer.from("valid") }]));
    const bytes = readFileSync(p);
    writeFileSync(join(root, "tail.zip"), Buffer.concat([bytes, Buffer.from("unknown tail")]));
    assert.throws(() => checkedZip(join(root, "tail.zip")));
    const entry = checkedZip(p);
    const forged = { ...entry, crc: entry.crc ^ 1 };
    await assert.rejects(inspectArchive(p, forged, join(root, "crc"), new Budget()), /CRC/);
  }));

test("artifact tar traversal duplicates links and malformed UTF8 retain refusal rather than partial credit", async () =>
  temp(async (root) => {
    for (const [index, rows] of [
      [{ name: "../escape", body: Buffer.from("x") }],
      [
        { name: "evidence/a", body: Buffer.from("first") },
        { name: "evidence/a", body: Buffer.from("second") },
      ],
      [{ name: "evidence/link", body: Buffer.alloc(0), type: "2" }],
    ].entries()) {
      const p = join(root, `bad-${index}.zip`);
      await zip(p, tarFixture(rows));
      await assert.rejects(
        inspectArchive(p, checkedZip(p), join(root, `out-${index}`), new Budget()),
      );
    }
    const bad = Buffer.from([255, 65, 66, 67, 240]),
      p = join(root, "utf8.zip");
    await zip(p, tarFixture([{ name: "evidence/bad.stdout", body: bad }]));
    const out = join(root, "utf8");
    await assert.rejects(
      inspectArchive(p, checkedZip(p), out, new Budget()),
      /invalid full raw UTF8/,
    );
    const rows = JSON.parse(readFileSync(join(out, "member-index.json"), "utf8"));
    assert.equal(rows[0].bytes, bad.length);
    assert.equal(rows[0].sha256, hash(bad));
    assert.deepEqual(readFileSync(join(out, "members/evidence/bad.stdout")), bad);
  }));

test("reader resource ceilings and expired work refuse without consuming failure-report reserve", () => {
  const budget = new Budget();
  for (const key of ["zip", "elf", "text", "protocol"] as const)
    assert.throws(() => budget.charge(key, limits[key] + 1));
  assert.equal(budget.highWater, 0);
  budget.charge("protocol", limits.protocol - 1024 * 1024);
  assert.throws(() => budget.charge("protocol", 1));
  budget.charge("protocol", 512, true);
  assert(budget.highWater < 944 * 1024 * 1024);
  const saved = process.env.PRODUCT_ARTIFACT_READER_DEADLINE_MS;
  process.env.PRODUCT_ARTIFACT_READER_DEADLINE_MS = "1";
  assert.throws(() => remaining(), /deadline/);
  budget.charge("protocol", 512, true);
  process.env.PRODUCT_ARTIFACT_READER_DEADLINE_MS = saved;
  const tap = [
    ...controlNames.map((name, index) => `ok ${index + 1} - ${name}`),
    "1..13",
    "# tests 13",
    "# pass 13",
    "# fail 0",
    "# cancelled 0",
    "# skipped 0",
    "# todo 0",
  ].join("\n");
  requireControls(Buffer.from(tap));
  for (const broken of [
    tap.replace("# pass 13", "# pass 0"),
    tap.replace("# skipped 0", "# skipped 1"),
    tap.replace("ok 1 - ", "not ok 1 - "),
    tap + "\n1..13",
    tap.replace(controlNames[0], "substitute"),
  ])
    assert.throws(() => requireControls(Buffer.from(broken)));
  const absoluteTap = [
    ...ABSOLUTE_CONTROL_NAMES.map((name, index) => `ok ${index + 1} - ${name}`),
    "1..5",
    "# tests 5",
    "# pass 5",
    "# fail 0",
    "# cancelled 0",
    "# skipped 0",
    "# todo 0",
  ].join("\n");
  verifyAbsoluteControls(absoluteTap);
  assert.throws(() => verifyAbsoluteControls(absoluteTap.replace("# skipped 0", "# skipped 1")));
  const originalWrite = fs.writeSync;
  try {
    for (const count of [0, -1, 0.5, 2]) {
      fs.writeSync = (() => count) as typeof fs.writeSync;
      syncBuiltinESMExports();
      assert.throws(() => writeFd(123, Buffer.from("x")), /no valid progress/u);
    }
  } finally {
    fs.writeSync = originalWrite;
    syncBuiltinESMExports();
  }
});

test("HTTP raw statuses precede fatal decode and one exact ZIP transfer never retries or leaks a signed URL", async () =>
  temp(async (root) => {
    const saved = process.env.GH_TOKEN;
    process.env.GH_TOKEN = "fixture-token-never-log";
    try {
      let calls = 0;
      const bad = Buffer.from([255, 65]);
      const invalid: typeof fetch = async () => {
        calls++;
        return new Response(bad, { status: 200 });
      };
      await assert.rejects(requestJSON("actions/runs/1", "bad", root, new Budget(), invalid));
      assert.equal(calls, 1);
      assert.deepEqual(readFileSync(join(root, "bad.raw")), bad);
      assert.equal(json(join(root, "bad-transport.json")).status, 200);
      const payload = Buffer.from("bytes"),
        p = { ...policies[0]!, bytes: payload.length, sha256: "0".repeat(64) };
      calls = 0;
      const once: typeof fetch = async (_url, init) => {
        calls++;
        if (calls === 1)
          return new Response(null, {
            status: 302,
            headers: { location: "https://signed.invalid/secret-query" },
          });
        assert.equal(init?.headers, undefined);
        return new Response(payload, { status: 200 });
      };
      const out = join(root, "zip");
      mkdirSync(out);
      await assert.rejects(download(p, join(root, "partial.zip"), out, new Budget(), once));
      assert.equal(calls, 2);
      assert.equal(json(join(out, "zip-transport.json")).complete, true);
      assert(!readFileSync(join(out, "zip-api-http.json"), "utf8").includes("secret-query"));
      assert.deepEqual(readFileSync(join(root, "partial.zip")), payload);
      const transportError: typeof fetch = async () => {
        throw new Error("https://signed.invalid/DO-NOT-LOG");
      };
      await assert.rejects(
        requestJSON("actions/runs/2", "error", root, new Budget(), transportError),
      );
      assert.equal(json(join(root, "error-transport.json")).error, "Error");
      assert(!readFileSync(join(root, "error-transport.json"), "utf8").includes("DO-NOT-LOG"));
      const realNow = Date.now;
      let metadataClock = realNow();
      Date.now = () => metadataClock;
      try {
        await assert.rejects(
          requestJSON("actions/runs/3", "late-metadata", root, new Budget(), async () => {
            metadataClock += 10_001;
            return new Response("{}", { status: 200 });
          }),
        );
        assert.equal(json(join(root, "late-metadata-http.json")).status, 200);
        assert.equal(json(join(root, "late-metadata-transport.json")).error, "AssertionError");
      } finally {
        Date.now = realNow;
      }
      for (const phase of ["descriptor", "signed", "body", "fsync"] as const) {
        const now = Date.now,
          open = fs.openSync,
          fsync = fs.fsyncSync;
        let clock = now(),
          descriptor = -1,
          delayed = false,
          attempts = 0;
        const destination = join(root, `${phase}.zip`),
          evidence = join(root, phase);
        mkdirSync(evidence);
        Date.now = () => clock;
        fs.openSync = ((...args: Parameters<typeof fs.openSync>) => {
          const fd = open(...args);
          if (String(args[0]) === destination) {
            descriptor = fd;
            if (phase === "descriptor") clock += 180_001;
          }
          return fd;
        }) as typeof fs.openSync;
        fs.fsyncSync = (fd) => {
          fsync(fd);
          if (phase === "fsync" && fd === descriptor && !delayed) {
            delayed = true;
            clock += 180_001;
          }
        };
        syncBuiltinESMExports();
        const timed: typeof fetch = async () => {
          attempts++;
          if (attempts === 1) {
            if (phase === "signed") clock += 180_001;
            return new Response(null, {
              status: 302,
              headers: { location: "https://signed.invalid/secret" },
            });
          }
          if (phase === "body") clock += 180_001;
          return new Response(payload, { status: 200 });
        };
        try {
          await assert.rejects(
            download({ ...p, sha256: hash(payload) }, destination, evidence, new Budget(), timed),
          );
          assert.equal(attempts, phase === "descriptor" ? 0 : phase === "signed" ? 1 : 2);
          const receipt = json(join(evidence, "zip-transport.json"));
          assert.equal(receipt.timeoutMs, 180_000);
          assert.equal(Number(receipt.attemptDeadlineMs) - Number(receipt.startedAtMs), 180_000);
          assert.equal(receipt.error, "AssertionError");
        } finally {
          Date.now = now;
          fs.openSync = open;
          fs.fsyncSync = fsync;
          syncBuiltinESMExports();
        }
      }
    } finally {
      if (saved === undefined) delete process.env.GH_TOKEN;
      else process.env.GH_TOKEN = saved;
    }
  }));

test("five immutable producer policies refuse expired wrong-run and cross-source artifact metadata", () => {
  assert.equal(policies.length, 5);
  assert.equal(new Set(policies.map((p) => p.artifact)).size, 5);
  for (const p of policies) {
    const step =
        p.outcome === "success"
          ? "Execute exact native and public edit API correctness laws"
          : "Retain fresh ordinary and text-equivalent symbolized ELF plus assembly",
      run = {
        id: p.run,
        workflow_id: workflowId,
        path: ".github/workflows/pr-performance-observation.yml",
        run_attempt: 1,
        event: "workflow_dispatch",
        status: "completed",
        conclusion: p.outcome,
        head_sha: p.controller,
        repository: { id: repositoryId, full_name: repository },
        head_repository: { id: repositoryId, full_name: repository },
      },
      artifact = {
        id: p.artifact,
        name: p.name,
        size_in_bytes: p.bytes,
        digest: `sha256:${p.sha256}`,
        expired: false,
        workflow_run: {
          id: p.run,
          head_sha: p.controller,
          repository_id: repositoryId,
          head_repository_id: repositoryId,
        },
      },
      job = {
        id: p.job,
        run_id: p.run,
        run_attempt: 1,
        head_sha: p.controller,
        status: "completed",
        conclusion: p.outcome,
        steps: [
          { number: 1, status: "completed", name: step, conclusion: p.outcome },
          {
            number: 2,
            status: "completed",
            name: "Strict-check and require fifteen named positive refusal controls",
            conclusion: "success",
          },
          {
            number: 3,
            status: "completed",
            name:
              p.outcome === "success"
                ? "Package all partial source native executable and process bytes"
                : "Package all partial source executable and process bytes",
            conclusion: "success",
          },
        ],
      };
    metadata(p, run, artifact, job);
    assert.throws(() => metadata(p, { ...run, run_attempt: 2 }, artifact, job));
    assert.throws(() => metadata(p, run, { ...artifact, expired: true }, job));
    assert.throws(() =>
      metadata(p, run, { ...artifact, workflow_run: { id: p.run, head_sha: "a".repeat(40) } }, job),
    );
  }
});

test("actual ELF file layout text bytes and all three historical address refusals stay exact", async () =>
  temp(async (root) => {
    const path = join(root, "fixture.elf"),
      body = elfFixture();
    writeFileSync(path, body);
    const layout = textLayout(path);
    assert.equal(layout.address, 4224);
    assert.equal(layout.bytes, 3);
    assert.equal(inspectText(path, layout).sha256, hash(body.subarray(128, 131)));
    const malformed = Buffer.from(body);
    malformed.writeBigUInt64LE(9999n, 640 + 16);
    writeFileSync(path, malformed);
    assert.throws(() => textLayout(path), /map actual executable/);
    for (const p of policies.filter((p) => p.outcome === "failure")) {
      const log = `AssertionError [ERR_ASSERTION]\n at sameText (file:///contract.ts:237:10)\n at file:///run-codegen.ts:166:3\n actual: ${p.auxiliaryVA}n\n expected: ${p.ordinaryVA}n\n`;
      fatalContext(p, log);
      assert.throws(() =>
        fatalContext(p, log.replace(String(p.auxiliaryVA), String(p.ordinaryVA))),
      );
      assert.throws(() => fatalContext(p, log + "ERR_STRING_TOO_LONG"));
    }
    assert(normalArgs("release").includes("-vv"));
    assert(normalArgs("kernel").includes("--no-run"));
    assert(normalArgs("ci-opt").includes('profile.ci-opt.lto="thin"'));
    rmSync(path);
    const wide = wideElfFixture(33 * MiB),
      archive = join(root, "wide.zip"),
      auxiliary = join(root, "one-auxiliary.elf"),
      budget = new Budget();
    await zip(archive, tarFixture([{ name: "evidence/elf/ordinary", body: wide }]));
    const entry = checkedZip(archive),
      members = await inspectArchive(archive, entry, join(root, "wide"), budget),
      ordinary = members.get("evidence/elf/ordinary")!;
    budget.charge("elf", wide.length);
    writeFileSync(auxiliary, wide);
    const text = inspectText(auxiliary, textLayout(auxiliary));
    assert(text.bytes > limits.text);
    const options = {
      zip: archive,
      entry,
      ordinary,
      text,
      auxiliary: { path: auxiliary, offset: text.offset, bytes: text.bytes },
    };
    const equal = await compareArchivedText(options);
    assert.equal(equal.equal, true);
    assert.equal(equal.textBytes, 33 * MiB);
    assert.equal(equal.maximumChunkBytes, 64 * 1024);
    assert.equal(budget.totals.text, 0);
    const fd = fs.openSync(auxiliary, "r+");
    try {
      fs.writeSync(fd, Buffer.from([0]), 0, 1, text.offset + text.bytes - 1);
    } finally {
      fs.closeSync(fd);
    }
    assert.equal((await compareArchivedText(options)).equal, false);
    await assert.rejects(
      compareArchivedText({ ...options, ordinary: { ...ordinary, sha256: "0".repeat(64) } }),
    );
    await assert.rejects(
      compareArchivedText({ ...options, entry: { ...entry, crc: entry.crc ^ 1 } }),
      /CRC/u,
    );
  }));

test("pure wire custody refuses zero tests changed copies and source images while production rejects fixture authority", async () =>
  temp((root) => {
    const fixture = custodyFixture(join(root, "positive"));
    const positive = checkCorrectnessCustody(fixture.evidence, fixture.manifestBytes, 3, 1);
    assert.equal(positive.lawCount, 3);
    assert.equal(positive.rawRecords, 44);
    assert.equal(positive.elfs.length, 4);
    assert.throws(() => correctness(fixture.evidence, policies[0]!));
    assert.throws(() => correctness(fixture.evidence, policies[4]!));
    for (const [index, mutation] of ["zero", "copy", "source"].entries()) {
      const f = custodyFixture(join(root, String(index)));
      if (mutation === "source") f.put("evidence/source/fixture.rs", "changed bytes\n");
      else if (mutation === "zero") {
        const p = f.evidence.json("evidence/target-1-law-00.process.json");
        f.process(
          "target-1-law-00",
          String(p.executable),
          p.args as string[],
          "running 0 tests\ntest result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\n",
        );
      } else {
        for (const suffix of ["process", "exit"]) {
          const p = f.evidence.json(`evidence/target-1-law-00.${suffix}.json`);
          p.executable = "/producer/source/target/ci/deps/vize_l0";
          f.put(`evidence/target-1-law-00.${suffix}.json`, p);
        }
      }
      assert.throws(() => checkCorrectnessCustody(f.evidence, f.manifestBytes, 3, 1));
    }
  }));
