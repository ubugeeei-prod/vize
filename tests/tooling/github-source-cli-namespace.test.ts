import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  sourceCliProducerOutputs,
  sourceCliQualificationNamespace,
} from "../../tools/support/compat/github/source-cli-identity.ts";

const original = {
  sha256: "1".repeat(64),
  "receipt-sha256": "2".repeat(64),
  "producer-attempt": "1",
};
const selected = { ...original, "qualification-namespace": "-retirement-full" };

void test("source CLI namespaces preserve ordinary custody and bind full producers to full consumers", () => {
  assert.equal(sourceCliQualificationNamespace(""), "");
  assert.equal(sourceCliQualificationNamespace("-retirement-full"), "-retirement-full");
  assert.deepEqual(sourceCliProducerOutputs(JSON.stringify(original), "2"), original);
  const ordinary = { ...original, "qualification-namespace": "" };
  assert.deepEqual(sourceCliProducerOutputs(JSON.stringify(ordinary), "2"), ordinary);
  assert.deepEqual(
    sourceCliProducerOutputs(JSON.stringify(selected), "2", "-retirement-full"),
    selected,
  );
  for (const [outputs, namespace] of [
    [original, "-retirement-full"],
    [ordinary, "-retirement-full"],
    [selected, ""],
    [{ ...selected, "qualification-namespace": "-foreign" }, "-retirement-full"],
    [{ ...selected, "qualification-namespace": null }, "-retirement-full"],
    [{ ...selected, extra: "ignored" }, "-retirement-full"],
    [{ ...selected, "producer-attempt": "3" }, "-retirement-full"],
    [{ ...selected, sha256: "foreign" }, "-retirement-full"],
    [selected, "-retirement-full/../source-cli"],
  ] as const) {
    assert.throws(() => sourceCliProducerOutputs(JSON.stringify(outputs), "2", namespace));
  }
  for (const value of [null, [], "", 1, { ...original, ["__proto__"]: "ignored" }])
    assert.throws(() => sourceCliProducerOutputs(JSON.stringify(value), "2"));
});

void test("producer CLI emits no download identity after missing, foreign or malformed namespace custody", () => {
  const root = mkdtempSync(join(tmpdir(), "vize-source-cli-namespace-"));
  const output = join(root, "outputs");
  const adapter = fileURLToPath(
    new URL("../../tools/support/compat/github/source-cli-artifact.ts", import.meta.url),
  );
  try {
    const run = (outputs: unknown, namespace: string) => {
      writeFileSync(output, "");
      return spawnSync(process.execPath, [adapter, "producer"], {
        cwd: root,
        env: {
          ...process.env,
          GITHUB_OUTPUT: output,
          GITHUB_RUN_ATTEMPT: "2",
          SOURCE_CLI_PRODUCER_OUTPUTS: JSON.stringify(outputs),
          SOURCE_CLI_QUALIFICATION_NAMESPACE: namespace,
        },
        encoding: "utf8",
        timeout: 30_000,
      });
    };
    const valid = run(selected, "-retirement-full");
    assert.equal(valid.status, 0, valid.stderr);
    assert.equal(
      readFileSync(output, "utf8"),
      Object.entries(selected)
        .map(([key, value]) => `${key}=${value}\n`)
        .join(""),
    );
    for (const [outputs, namespace] of [
      [original, "-retirement-full"],
      [selected, ""],
      [{ ...selected, "qualification-namespace": "-foreign" }, "-retirement-full"],
    ] as const) {
      const invalid = run(outputs, namespace);
      assert.notEqual(invalid.status, 0);
      assert.equal(readFileSync(output, "utf8"), "");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
