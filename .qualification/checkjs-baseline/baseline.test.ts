/** Counterexamples for capture integrity; no product binary is executed. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseObservation } from "./baseline.ts";
import { retainAttempt } from "./capture.ts";
import { generatedRequests, retainGenerated } from "./generated.ts";
import { validateNativeCache } from "./cache-evidence.ts";
import { object, parseJson, sha } from "./protocol.ts";
const root = path.dirname(fileURLToPath(import.meta.url));
const example = () => ({
  files: [
    {
      file: "App.vue",
      diagnostics: ["error:2:3 [TS2322] unit", "error:2:3 [TS2322] unit"],
    },
  ],
  programs: [
    {
      root: ".",
      tsconfig: "tsconfig.json",
      compilerOptions: { strict: true, checkJs: true, paths: { unit: ["full-metadata"] } },
      files: ["App.vue"],
    },
  ],
  errorCount: 2,
  warningCount: 0,
  fileCount: 1,
});
test("full packets retain exact program options and diagnostic duplicates", () => {
  const input = example(),
    output = parseObservation(Buffer.from(JSON.stringify(input)), ["App.vue"]);
  assert.deepEqual(output.full, input);
  assert.deepEqual(output.diagnosticPacket.programs, input.programs);
  assert.deepEqual(output.diagnosticPacket.files[0]!.diagnostics, input.files[0]!.diagnostics);
});
test("dropped files, counters, hidden metadata and malformed UTF8 refuse the observation", () => {
  for (const alter of [
    (v: ReturnType<typeof example>) => {
      v.files.length = 0;
    },
    (v: ReturnType<typeof example>) => {
      v.errorCount = 1;
    },
    (v: ReturnType<typeof example>) => {
      Reflect.set(v.programs[0]!, "unreviewed", true);
    },
    (v: ReturnType<typeof example>) => {
      Reflect.set(v.files[0]!, "virtualTs", "unexpected schema field");
    },
  ]) {
    const value = example();
    alter(value);
    assert.throws(() => parseObservation(Buffer.from(JSON.stringify(value)), ["App.vue"]));
  }
  assert.throws(() => parseObservation(Buffer.from([0xc3, 0x28]), ["App.vue"]), TypeError);
});
test("corrupt first cache preserves raw output, process failure and every later native member", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "checkjs-capture-control-"));
  try {
    const cache = path.join(directory, "cache"),
      output = path.join(directory, "output");
    fs.mkdirSync(cache);
    fs.mkdirSync(output);
    const files = {
      "a.tsbuildinfo": "{",
      "a.receipt.tsbuildinfo": '{"key":"a"}',
      "z.tsbuildinfo": "later native bytes",
      "z.receipt.tsbuildinfo": '{"key":"z"}',
    };
    for (const [file, data] of Object.entries(files))
      fs.writeFileSync(path.join(cache, file), data);
    const stdout = Buffer.from([0xc3, 0x28]),
      stderr = Buffer.from("unit error"),
      command = ["/unit/fake", "check"];
    const kept = retainAttempt(
      output,
      cache,
      { command },
      { stdout, stderr, status: null, signal: "SIGTERM", error: new Error("unit deadline") },
    );
    fs.writeFileSync(path.join(directory, "later.js.virtual.ts"), "unit retained JS output");
    fs.writeFileSync(path.join(directory, "__vize_helpers.d.ts"), "unit retained shared output");
    const generated = retainGenerated(directory, ["missing.vue", "later.js"], output);
    assert.throws(() => validateNativeCache(kept.native));
    assert.deepEqual(generatedRequests(["missing.vue", "later.js"]), [
      "missing.vue",
      "later.js",
      "__vize_helpers.d.ts",
    ]);
    assert.equal(generated.length, 3);
    assert.equal(generated[0]!.present, false);
    assert.equal(
      fs.readFileSync(path.join(output, "generated/later.js.virtual.ts"), "utf8"),
      "unit retained JS output",
    );
    assert.equal(
      fs.readFileSync(path.join(output, "generated/__vize_helpers.d.ts"), "utf8"),
      "unit retained shared output",
    );
    const process = object(parseJson(fs.readFileSync(path.join(output, "process.json"), "utf8")));
    assert.deepEqual(process, {
      command,
      status: null,
      signal: "SIGTERM",
      error: "unit deadline",
      stdoutSha256: sha(stdout),
      stderrSha256: sha(stderr),
    });
    for (const [file, data] of Object.entries(files))
      assert.equal(
        fs.readFileSync(path.join(output, "cache-after/raw-build-info", file), "utf8"),
        data,
      );
    assert.deepEqual(fs.readFileSync(path.join(output, "stdout.json")), stdout);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
test("an externally hashed unreviewed plan refuses before any product or provider execution", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "checkjs-review-control-"));
  try {
    for (const file of [
      "baseline.ts",
      "capture.ts",
      "generated.ts",
      "protocol.ts",
      "cache-evidence.ts",
    ])
      fs.copyFileSync(path.join(root, file), path.join(directory, file));
    const plan = object(parseJson(fs.readFileSync(path.join(root, "plan.candidate.json"), "utf8")));
    plan.reviewed = false;
    const bytes = Buffer.from(JSON.stringify(plan));
    fs.writeFileSync(path.join(directory, "plan.candidate.json"), bytes);
    const result = spawnSync(process.execPath, [path.join(directory, "baseline.ts"), "admit"], {
      env: { ...process.env, PLAN_SHA256: sha(bytes), EVIDENCE: path.join(directory, "evidence") },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr.toString(), /root must review/);
    assert.ok(!fs.existsSync(path.join(directory, "evidence/admission.json")));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
