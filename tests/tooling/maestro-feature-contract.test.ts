import assert from "node:assert/strict";
import { test } from "node:test";

import {
  checkWorkflowJobSources,
  readRepoFile,
  workflowJobBody,
} from "./support/github-workflows.ts";

test("check workflow enforces the Maestro non-native feature contract", () => {
  const workflow = checkWorkflowJobSources();
  const command = readRepoFile(
    ".x",
    "ci",
    "commands",
    "github",
    "check-maestro-feature-contract.ts",
  );

  assert.match(
    workflowJobBody(workflow, "rust-clippy-portability"),
    /node \.x\/ci\/commands\/github\/check-maestro-feature-contract\.ts/,
  );
  assert.match(command, /RUSTFLAGS: "-D warnings"/);
  assert.match(command, /"check",\s*"-p",\s*"vize_language_server",\s*"--no-default-features"/);
  assert.match(
    command,
    /"test",\s*"-p",\s*"vize_language_server",[\s\S]*"--test",\s*"non_native_structural"/,
  );
  assert.match(command, /"--features",\s*"glyph"/);
  assert.match(command, /"--features",\s*"glyph",[\s\S]*"--test",\s*"non_native_structural"/);
});
