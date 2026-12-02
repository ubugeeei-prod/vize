import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import { readAutomationPrograms } from "./support/automation-source.ts";

const restore = parse(
  readAutomationPrograms(".github", "actions", "restore-source-cli", "action.yml"),
) as {
  runs: {
    steps: {
      name?: string;
      run?: string;
      if?: string;
      "continue-on-error"?: boolean;
    }[];
  };
};

test("source CLI toolchain provisioning precedes bounded identity and cannot ignore failure", () => {
  const steps = restore.runs.steps;
  const setup = steps.findIndex((step) => step.run === "rustup toolchain install --no-self-update");
  const identity = steps.findIndex((step) => step.run?.includes("source-cli-artifact.ts restore"));
  assert.ok(setup >= 0 && setup < identity);
  assert.equal(steps[setup].if, undefined);
  assert.equal(steps[identity].if, undefined);
  for (const step of steps) assert.notEqual(step["continue-on-error"], true);

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "source-cli-toolchain-failure-"));
  try {
    const invoked = path.join(directory, "invoked");
    fs.writeFileSync(
      path.join(directory, "rustup"),
      '#!/bin/sh\nprintf "%s\\n" "$@" > "$TOOLCHAIN_PROBE_ARGS"\nprintf "installation refused\\n" >&2\nexit 37\n',
      { mode: 0o755 },
    );
    const result = spawnSync(
      "/bin/bash",
      ["--noprofile", "--norc", "-e", "-o", "pipefail", "-c", steps[setup].run!],
      {
        env: {
          ...process.env,
          PATH: `${directory}${path.delimiter}${process.env.PATH ?? ""}`,
          TOOLCHAIN_PROBE_ARGS: invoked,
        },
        encoding: "utf8",
        timeout: 5_000,
      },
    );
    assert.equal(result.error, undefined);
    assert.equal(result.status, 37);
    assert.equal(result.stderr, "installation refused\n");
    assert.equal(fs.readFileSync(invoked, "utf8"), "toolchain\ninstall\n--no-self-update\n");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
