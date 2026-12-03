/** Actual filesystem refusal/retention controls; no Rust or product invocation. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { retainNativeCache, validateNativeCache } from "./cache-evidence.ts";
import { readJson, object } from "./protocol.ts";
function fixture(): { root: string; generated: string; evidence: string; cleanup: () => void } {
  assert.notEqual(
    process.getuid?.(),
    0,
    "physical permission-refusal controls require the actual unprivileged runner",
  );
  const kept = process.env.NORMAL_OBSERVER_CONTROL_ROOT;
  if (kept) fs.mkdirSync(kept, { recursive: true });
  const directory = fs.mkdtempSync(path.join(kept ?? os.tmpdir(), "bounded-native-retention-"));
  const root = path.join(directory, "cache"),
    generated = path.join(root, "canon/project");
  fs.mkdirSync(path.join(generated, ".vize-buildinfo"), { recursive: true });
  for (const [relative, bytes] of Object.entries({
    ".vize-buildinfo/a.tsbuildinfo": "unreadable actual bytes",
    ".vize-buildinfo/a.receipt.tsbuildinfo": '{"key":"first-pair"}',
    ".vize-buildinfo/z.tsbuildinfo": "later actual native bytes",
    ".vize-buildinfo/z.receipt.tsbuildinfo": '{"key":"last-pair"}',
    "tsconfig.json": '{"files":["src/App.vue.ts"]}',
    "src/App.vue.ts": "export const observed = 1;\n",
    "__vize_helpers.d.ts": "declare const helper: unknown;\n",
  })) {
    const file = path.join(generated, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  }
  return {
    root,
    generated,
    evidence: path.join(directory, "evidence"),
    cleanup: () => {
      if (!kept) fs.rmSync(directory, { recursive: true, force: true });
    },
  };
}
test("unreadable first native member does not skip later native pairs or their generated sources", () => {
  const ctx = fixture(),
    unreadable = path.join(ctx.generated, ".vize-buildinfo/a.tsbuildinfo");
  try {
    fs.chmodSync(unreadable, 0);
    const retained = retainNativeCache(ctx.root, ctx.evidence);
    assert.equal(retained.files.length, 3);
    assert.equal(retained.inputs.length, 3);
    assert.equal(retained.issues.length, 1);
    assert.ok(
      retained.attempts.some((entry) => entry.path === unreadable && entry.outcome === "refused"),
    );
    assert.equal(
      retained.files.find((entry) => entry.path.endsWith("z.tsbuildinfo"))!.data.toString(),
      "later actual native bytes",
    );
    assert.throws(() => validateNativeCache(retained), /complete eligible cache collection/u);
    assert.equal(fs.existsSync(ctx.root), true);
    assert.equal(fs.existsSync(unreadable), true);
    assert.equal(
      object(readJson(path.join(ctx.evidence, "retained-cache.json"))).validationStarted,
      false,
    );
  } finally {
    fs.chmodSync(unreadable, 0o600);
    ctx.cleanup();
  }
});
test("unreadable generated source does not skip later source bytes or any native member", () => {
  const ctx = fixture(),
    unreadable = path.join(ctx.generated, "__vize_helpers.d.ts");
  try {
    fs.chmodSync(unreadable, 0);
    const retained = retainNativeCache(ctx.root, ctx.evidence);
    assert.equal(retained.files.length, 4);
    assert.equal(retained.inputs.length, 2);
    assert.equal(retained.issues.length, 1);
    assert.ok(retained.inputs.some((entry) => entry.original.endsWith("src/App.vue.ts")));
    assert.throws(() => validateNativeCache(retained), /complete eligible cache collection/u);
    assert.ok(fs.existsSync(unreadable));
  } finally {
    fs.chmodSync(unreadable, 0o600);
    ctx.cleanup();
  }
});
test("unreadable native directory keeps its discovery refusal and still captures its known source root", () => {
  const ctx = fixture(),
    unreadable = path.join(ctx.generated, ".vize-buildinfo");
  try {
    fs.chmodSync(unreadable, 0);
    const retained = retainNativeCache(ctx.root, ctx.evidence);
    assert.equal(retained.files.length, 0);
    assert.equal(retained.inputs.length, 3);
    assert.equal(retained.issues.length, 1);
    assert.ok(
      retained.attempts.some(
        (entry) =>
          entry.kind === "directory" && entry.path === unreadable && entry.outcome === "refused",
      ),
    );
    assert.throws(() => validateNativeCache(retained, true), /complete eligible cache collection/u);
    assert.ok(fs.existsSync(ctx.root));
  } finally {
    fs.chmodSync(unreadable, 0o700);
    ctx.cleanup();
  }
});
