import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileImage } from "../../../../support/release/computed_event_custody.ts";
import { command, repository, writeJson, output } from "./common.ts";

const addition = `  } else if (args[0] === "native") {
    import("./native/cli.js")
      .then(({ runNativeTargetCli }) => {
        process.exitCode = runNativeTargetCli(args.slice(1));
      })
      .catch(fail);
`;

/** The only admitted change to the existing CLI source is its private lazy branch. */
function inverse(candidate: string, previous: string): void {
  assert.equal(candidate.split(addition).length, 2, "one exact lazy branch");
  assert.equal(
    candidate.replace(addition, ""),
    previous,
    "complete ordinary CLI source stays unchanged",
  );
}

function admitCliChanges(changes: readonly string[]): void {
  const admitted = new Set([
    "M\tnpm/cli/src/cli.ts",
    "M\tnpm/cli/README.md",
    "M\tnpm/cli/scripts/package-tasks.cjs",
    "A\tnpm/cli/tests/native-targets.test.ts",
  ]);
  for (const change of changes)
    assert(
      admitted.has(change) || /^A\tnpm\/cli\/src\/native\/[a-z-]+\.ts$/u.test(change),
      `ordinary CLI source, build configuration and manifest must remain unchanged: ${change}`,
    );
}

/** Binds the entire current wrapper and its native producer to the actual PR base. */
export function verifySourceCustody(base: string): void {
  assert.match(base, /^[a-f\d]{40}$/u);
  command("fetch-base", ["git", "fetch", "--depth=1", "origin", base]);
  const candidate = readFileSync(path.join(repository, "npm/cli/src/cli.ts"), "utf8");
  const previous = command("base-cli-source", ["git", "show", `${base}:npm/cli/src/cli.ts`]).stdout;
  inverse(candidate, previous);
  const changes = command("complete-cli-diff", [
    "git",
    "diff",
    "--no-renames",
    "--name-status",
    base,
    "HEAD",
    "--",
    "npm/cli",
  ])
    .stdout.trim()
    .split("\n")
    .filter(Boolean);
  admitCliChanges(changes);
  assert.throws(() => admitCliChanges([...changes, "M\tnpm/cli/src/init.ts"]));
  assert.throws(() => admitCliChanges([...changes, "M\tnpm/cli/vite.config.ts"]));
  for (const changed of [
    `${candidate}\n`,
    candidate.replace("assertMatchingNativeVersion();", "void 0;"),
    candidate.replace("import { createRequire }", "import { createRequire, registerHooks }"),
    candidate.replace('require("@vizejs/native")', 'require("different-native-provider")'),
    candidate.replace(addition, `${addition}${addition}`),
  ]) {
    assert.notEqual(changed, candidate);
    assert.throws(() => inverse(changed, previous));
  }
  command("unchanged-native-producer", [
    "git",
    "diff",
    "--exit-code",
    base,
    "HEAD",
    "--",
    "Cargo.toml",
    "Cargo.lock",
    "crates",
    "npm/native",
    "npm/cli/package.json",
    "npm/cli/bin",
  ]);
  writeJson(path.join(output, "source-custody.json"), {
    base,
    source: command("candidate-source", ["git", "rev-parse", "HEAD"]).stdout.trim(),
    admission: "exact additive lazy npm CLI branch",
    ordinaryCli: fileImage(path.join(repository, "npm/cli/src/cli.ts")),
    executable: fileImage(path.join(repository, "npm/cli/bin/vize")),
    manifest: fileImage(path.join(repository, "npm/cli/package.json")),
    negativeControls: 7,
    completeCliChanges: changes,
    nativeProducerChanged: false,
  });
}
