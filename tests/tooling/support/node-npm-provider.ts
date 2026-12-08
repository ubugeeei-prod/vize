import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";

/** Owned filesystem layout for command-planning tests; these files never execute. */
export function nodeNpmProvider(t: TestContext, layout: "posix" | "windows" = "posix") {
  const root = mkdtempSync(join(tmpdir(), "vize-node-npm-provider-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const node = join(root, "provider", layout === "windows" ? "node.exe" : "bin/node");
  const npm = join(
    root,
    "provider",
    layout === "windows" ? "node_modules" : "lib/node_modules",
    "npm/bin/npm-cli.js",
  );
  for (const file of [node, npm]) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "// command-planning provider fixture\n");
  }
  return { root, node, npm };
}
