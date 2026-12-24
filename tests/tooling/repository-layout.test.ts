import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  inProductRoots,
  inRustRoots,
  isRepositoryRoot,
  javascriptPackageDirectories,
  rustPackageDirectory,
  rustPackages,
  rustRoots,
} from "../../tools/support/repository-layout.ts";
import { readRepoFile, root } from "./support/github-workflows.ts";

test("the layout finds the packages of this checkout by name", () => {
  assert.equal(isRepositoryRoot(root), true);
  const checker = rustPackageDirectory(root, "vize_canon");
  assert.ok(checker);
  assert.equal(inRustRoots(`${checker}/src/lib.rs`), true);
  assert.equal(inProductRoots(`${checker}/src/lib.rs`), true);
  assert.equal(rustPackageDirectory(root, "vize_missing"), undefined);
  const names = javascriptPackageDirectories(root).map(
    (directory) =>
      JSON.parse(fs.readFileSync(path.join(root, directory, "package.json"), "utf8")).name,
  );
  for (const name of ["vize", "@vizejs/native", "@vizejs/vite-plugin"])
    assert.ok(names.includes(name), name);
});

test("a package is found at any depth, by its name and not its folder", (t) => {
  const checkout = fs.mkdtempSync(path.join(os.tmpdir(), "vize-layout-"));
  t.after(() => fs.rmSync(checkout, { recursive: true, force: true }));
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(checkout, file)), { recursive: true });
    fs.writeFileSync(path.join(checkout, file), text);
  };
  assert.equal(isRepositoryRoot(checkout), false);
  assert.deepEqual(rustPackages(checkout), []);
  write("crates/next/reader/Cargo.toml", '[package]\nname = "reader_crate"\n');
  write("crates/next/reader/tests/fixture/Cargo.toml", '[package]\nname = "fixture"\n');
  write("npm/group/tool/package.json", "{}");
  write("npm/group/tool/npm/linux/package.json", "{}");
  write("pnpm-workspace.yaml", "");
  assert.deepEqual(rustPackages(checkout), [
    { name: "reader_crate", directory: "crates/next/reader" },
  ]);
  assert.deepEqual(javascriptPackageDirectories(checkout), ["npm/group/tool"]);
  assert.equal(isRepositoryRoot(checkout), true);
});

test("workflow filters and scripts agree on the Rust folders", () => {
  const module = readRepoFile("tools/ci/lib/RepositoryLayout.pkl");
  const listed = /^rustRoots: List<String> = List\(([^)]*)\)$/mu.exec(module)?.[1];
  assert.ok(listed);
  assert.deepEqual(
    [...listed.matchAll(/"([^"]+)"/gu)].map(([, folder]) => folder),
    [...rustRoots],
  );
});
