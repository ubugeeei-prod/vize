import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { publicProcessDriverRevision } from "../../tools/benchmarks/scripts/public-mapper-process-install.ts";

test("provenance rejects dirty transitive driver code while allowing unrelated work", (t) => {
  const root = mkdtempSync(join(tmpdir(), "vize-process-provenance-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q");
  const parser = join(root, "tools/benchmarks/scripts/typecheck-corpus-pair-parse.ts");
  mkdirSync(join(root, "tools/benchmarks/scripts"), { recursive: true });
  writeFileSync(parser, "export {};\n");
  writeFileSync(join(root, "README.md"), "fixture\n");
  git("add", ".");
  git(
    "-c",
    "core.hooksPath=/dev/null",
    "-c",
    "commit.gpgsign=false",
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "-qm",
    "test: fixture",
  );
  const revision = git("rev-parse", "HEAD");
  assert.equal(publicProcessDriverRevision(root), revision);
  writeFileSync(join(root, "README.md"), "unrelated user work\n");
  assert.equal(publicProcessDriverRevision(root), revision);
  writeFileSync(parser, "export const changed = true;\n");
  assert.throws(() => publicProcessDriverRevision(root), /commit the measured driver/u);
});
