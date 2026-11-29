import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileImage } from "../../../../support/release/computed_event_custody.ts";
import { command, repository, writeJson, output } from "./common.ts";
import type { SourceBaseline } from "./source-baseline.ts";

import {
  admitCliChanges,
  cliSourceTransition,
  LAZY_NATIVE_BRANCH as addition,
} from "./source-contract.ts";

/** Binds the entire current wrapper and its native producer to the actual PR base. */
export function verifySourceCustody(baselineAuthority: SourceBaseline): void {
  const base = baselineAuthority.actualBase;
  assert.equal(
    command("baseline-source", ["git", "rev-parse", "HEAD"]).stdout.trim(),
    baselineAuthority.source,
  );
  assert.match(base, /^[a-f\d]{40}$/u);
  command("fetch-base", ["git", "fetch", "origin", base]);
  const candidate = readFileSync(path.join(repository, "npm/cli/src/cli.ts"), "utf8");
  const previous = command("base-cli-source", ["git", "show", `${base}:npm/cli/src/cli.ts`]).stdout;
  const transition = cliSourceTransition(candidate, previous);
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
  admitCliChanges(changes, transition);
  assert.throws(() => admitCliChanges([...changes, "M\tnpm/cli/src/init.ts"], transition));
  assert.throws(() => admitCliChanges([...changes, "M\tnpm/cli/vite.config.ts"], transition));
  for (const changed of [
    `${candidate}\n`,
    candidate.replace("assertMatchingNativeVersion();", "void 0;"),
    candidate.replace("import { createRequire }", "import { createRequire, registerHooks }"),
    candidate.replace('require("@vizejs/native")', 'require("different-native-provider")'),
    candidate.replace(addition, `${addition}${addition}`),
  ]) {
    assert.notEqual(changed, candidate);
    assert.throws(() => cliSourceTransition(changed, previous));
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
    baselineAuthority,
    source: command("candidate-source", ["git", "rev-parse", "HEAD"]).stdout.trim(),
    admission:
      transition === "addition"
        ? "exact additive lazy npm CLI branch"
        : "exact retained lazy npm CLI branch",
    transition,
    ordinaryCli: fileImage(path.join(repository, "npm/cli/src/cli.ts")),
    executable: fileImage(path.join(repository, "npm/cli/bin/vize")),
    manifest: fileImage(path.join(repository, "npm/cli/package.json")),
    negativeControls: 7,
    completeCliChanges: changes,
    nativeProducerChanged: false,
  });
}
