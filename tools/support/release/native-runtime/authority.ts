import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

export const runtimeArtifact = "npm-native-runtime";
export const runtimeName = "@vizejs/native-runtime";

export function git(args: readonly string[]): Buffer {
  return execFileSync("git", [...args], { maxBuffer: 16 * 1024 * 1024 });
}

/** The immutable generated workflow contains the canonical publisher inventory for that source. */
export function authority(ref = "HEAD") {
  assert(!ref.startsWith("-") && !/[\s\p{Cc}:]/u.test(ref), "one Git source reference required");
  const source = git(["rev-parse", `${ref}^{commit}`])
    .toString()
    .trim();
  assert.match(source, /^[a-f0-9]{40}$/);
  const workflow = git(["show", `${source}:.github/workflows/release.yml`]).toString();
  const declarations = [...workflow.matchAll(/^  RELEASE_JS_PACKAGES: (.+)$/gm)];
  assert.equal(declarations.length, 1, "one canonical JavaScript publication authority required");
  const directories = declarations[0]![1]!.trim().split(" ");
  assert.equal(new Set(directories).size, directories.length);
  for (const directory of directories) assert.match(directory, /^npm\/[a-z0-9_/-]+$/);
  const runtimes = directories.filter((directory) => {
    const manifest = JSON.parse(
      git(["show", `${source}:${directory}/package.json`]).toString(),
    ) as { name: string };
    return manifest.name === runtimeName;
  });
  assert(runtimes.length <= 1, "at most one canonical native runtime package required");
  return { source, directories, directory: runtimes[0] };
}
