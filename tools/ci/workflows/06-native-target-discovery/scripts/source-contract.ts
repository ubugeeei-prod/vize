import assert from "node:assert/strict";

export const LAZY_NATIVE_BRANCH = `  } else if (args[0] === "native") {
    import("./native/cli.js")
      .then(({ runNativeTargetCli }) => {
        process.exitCode = runNativeTargetCli(args.slice(1));
      })
      .catch(fail);
`;

export type CliSourceTransition = "addition" | "successor";

/** Preserve the whole ordinary wrapper, with one exact candidate feature branch. */
export function cliSourceTransition(candidate: string, previous: string): CliSourceTransition {
  assert.equal(candidate.split(LAZY_NATIVE_BRANCH).length, 2, "one exact lazy branch");
  const previousBranches = previous.split(LAZY_NATIVE_BRANCH).length - 1;
  assert(previousBranches === 0 || previousBranches === 1, "at most one predecessor lazy branch");
  assert.equal(
    candidate.replace(LAZY_NATIVE_BRANCH, ""),
    previous.replace(LAZY_NATIVE_BRANCH, ""),
    "complete ordinary CLI source stays unchanged",
  );
  return previousBranches === 0 ? "addition" : "successor";
}

/** Existing feature files can change only after the exact branch is present in the base. */
export function admitCliChanges(changes: readonly string[], transition: CliSourceTransition): void {
  assert(transition === "addition" || transition === "successor");
  const admitted = new Set([
    "M\tnpm/cli/src/cli.ts",
    "M\tnpm/cli/README.md",
    "M\tnpm/cli/scripts/package-tasks.cjs",
    "A\tnpm/cli/tests/native-targets.test.ts",
  ]);
  if (transition === "successor") admitted.add("M\tnpm/cli/tests/native-targets.test.ts");
  for (const change of changes) {
    const native = /^(A|M)\tnpm\/cli\/src\/native\/[a-z-]+\.ts$/u.exec(change);
    assert(
      admitted.has(change) ||
        (native !== null && (native[1] === "A" || transition === "successor")),
      `ordinary CLI source, build configuration and manifest must remain unchanged: ${change}`,
    );
  }
}
