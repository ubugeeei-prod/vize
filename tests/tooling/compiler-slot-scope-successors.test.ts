import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { currentCompilerModuleReference } from "../differential/compiler-module-reference.ts";

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

test("reviewed scope-attribute successors preserve archived complete modules", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "compiler-slot-successor-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const archived = Buffer.from("function ssrRender() { _push(`<p>slot</p>`); }\n");
  const current = Buffer.from("function ssrRender() { _push(`<p${_scopeId}>slot</p>`); }\n");
  fs.writeFileSync(path.join(root, "module.expected.txt"), archived);
  fs.writeFileSync(path.join(root, "module.slot-scope.expected.txt"), current);
  const fixture = {
    id: "compiler/sfc/ssr-slot-native-scope",
    inputs: { root: "ssr-slot-native-scope", files: [] },
    reference: { path: "module.expected.txt", sha256: digest(archived) },
    currentReference: {
      path: "module.slot-scope.expected.txt",
      sha256: digest(current),
      supersedesSha256: digest(archived),
      issue: "https://github.com/ubugeeei-prod/vize/issues/14442",
    },
  };
  assert.deepEqual(currentCompilerModuleReference(root, fixture, archived), current);
  assert.deepEqual(fs.readFileSync(path.join(root, "module.expected.txt")), archived);
  for (const candidate of [
    { ...fixture, reference: { ...fixture.reference, sha256: "0".repeat(64) } },
    {
      ...fixture,
      currentReference: { ...fixture.currentReference, supersedesSha256: "0".repeat(64) },
    },
    { ...fixture, currentReference: { ...fixture.currentReference, issue: "unreviewed" } },
  ])
    assert.throws(() => currentCompilerModuleReference(root, candidate, archived));
  assert.throws(() => currentCompilerModuleReference(root, fixture, Buffer.from("changed")));
  fs.writeFileSync(path.join(root, "module.slot-scope.expected.txt"), "tampered");
  assert.throws(
    () => currentCompilerModuleReference(root, fixture, archived),
    /immutable artifact SHA256 mismatch/,
  );
  const invalid = Buffer.from("export const = ;");
  fs.writeFileSync(path.join(root, "module.slot-scope.expected.txt"), invalid);
  assert.throws(
    () =>
      currentCompilerModuleReference(
        root,
        { ...fixture, currentReference: { ...fixture.currentReference, sha256: digest(invalid) } },
        archived,
      ),
    /complete expected module must parse/,
  );
});

test("a successor cannot skip or mutate an earlier complete reference", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "compiler-slot-chain-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const first = Buffer.from("first\n"),
    middle = Buffer.from("middle\n"),
    last = Buffer.from("last\n");
  for (const [file, bytes] of [
    ["first.txt", first],
    ["middle.txt", middle],
    ["last.txt", last],
  ] as const)
    fs.writeFileSync(path.join(root, file), bytes);
  const issue = "https://github.com/ubugeeei-prod/vize/issues/14442";
  const fixture = {
    id: "compiler/sfc/scope-chain",
    inputs: {},
    reference: { path: "first.txt", sha256: digest(first) },
    referenceHistory: [
      { path: "middle.txt", sha256: digest(middle), supersedesSha256: digest(first), issue },
    ],
    currentReference: {
      path: "last.txt",
      sha256: digest(last),
      supersedesSha256: digest(middle),
      issue,
    },
  };
  assert.deepEqual(currentCompilerModuleReference(root, fixture, first), last);
  assert.throws(() =>
    currentCompilerModuleReference(root, { ...fixture, referenceHistory: [] }, first),
  );
  fs.writeFileSync(path.join(root, "middle.txt"), "changed");
  assert.throws(
    () => currentCompilerModuleReference(root, fixture, first),
    /immutable artifact SHA256 mismatch/,
  );
});
