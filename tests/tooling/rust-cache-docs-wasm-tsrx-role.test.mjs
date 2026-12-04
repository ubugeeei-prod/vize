import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { parse, stringify } from "yaml";
import {
  docsWasmRecipeFiles,
  verifyDocsWasmConsumers,
} from "./support/rust-cache-docs-wasm-consumers.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const workflow = ".github/workflows/08-rspack.yml";
const action = "./head/.github/actions/setup-wild-http-recovery";

function fixture(t) {
  const directory = mkdtempSync(join(os.tmpdir(), "vize-tsrx-cache-role-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  cpSync(join(root, ".github"), join(directory, ".github"), { recursive: true });
  for (const file of docsWasmRecipeFiles) {
    mkdirSync(dirname(join(directory, file)), { recursive: true });
    cpSync(join(root, file), join(directory, file));
  }
  return directory;
}

function read(directory) {
  return parse(readFileSync(join(directory, workflow), "utf8"));
}

function write(directory, document, file = workflow) {
  writeFileSync(join(directory, file), stringify(document));
}

void test("the exact TSRX recovery action introduces no Docs WASM or NAPI cache role", (t) => {
  const directory = fixture(t);
  const accepted = verifyDocsWasmConsumers(directory);
  const document = read(directory);
  delete document.jobs["tsrx-no-map"];
  write(directory, document);
  assert.deepEqual(verifyDocsWasmConsumers(directory), accepted);
});

void test("TSRX recovery refuses changed metadata and foreign workflow or job owners", (t) => {
  for (const patch of [
    { with: { "wild-version": "0.9.1" } },
    { if: "always()" },
    { env: { EXTRA: "1" } },
    { "continue-on-error": true },
  ]) {
    const directory = fixture(t);
    const document = read(directory);
    const step = document.jobs["tsrx-no-map"].steps.find((item) => item.uses === action);
    assert.ok(step);
    Object.assign(step, patch);
    write(directory, document);
    assert.throws(() => verifyDocsWasmConsumers(directory), /TSRX observer recovery step changed/);
  }
  for (const foreign of ["workflow", "job"]) {
    const directory = fixture(t);
    const document = read(directory);
    const job = document.jobs["tsrx-no-map"];
    delete document.jobs["tsrx-no-map"];
    if (foreign === "job") document.jobs.unreviewed = job;
    else write(directory, { jobs: { "tsrx-no-map": job } }, ".github/workflows/foreign-tsrx.yml");
    write(directory, document);
    assert.throws(
      () => verifyDocsWasmConsumers(directory),
      /unreviewed local cache consumer action/,
    );
  }
});

void test("the TSRX role still scans the canonical recovery action metadata", (t) => {
  const directory = fixture(t);
  const file = ".github/actions/setup-wild-http-recovery/action.yml";
  const document = parse(readFileSync(join(directory, file), "utf8"));
  document.runs.steps.push({ uses: "./unreviewed-recovery-action" });
  write(directory, document, file);
  assert.throws(() => verifyDocsWasmConsumers(directory), /unreviewed local cache consumer action/);
});
