import { readToolingProgram } from "./support/program-path.ts";
import { readAutomationPrograms } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { readRepoFile } from "./support/github-workflows.ts";

function retryWrapperSource(): string {
  const action = readAutomationPrograms(".github", "actions", "setup-ubuntu-archive", "action.yml");
  assert.match(
    action,
    /sudo tee \/usr\/local\/bin\/vize-ci-apt-retry[^\n]*scripts\/retry-apt\.sh/u,
  );
  return readRepoFile(".github/actions/setup-ubuntu-archive/scripts/retry-apt.sh");
}

test("apt retry wrapper preserves observable retry behavior", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "vize-apt-retry-"));
  try {
    const bin = path.join(dir, "bin");
    const wrapper = path.join(bin, "vize-ci-apt-retry");
    const sudo = path.join(bin, "sudo");
    const probe = path.join(dir, "probe.sh");
    mkdirSync(bin);
    writeFileSync(wrapper, retryWrapperSource(), { mode: 0o755 });
    writeFileSync(sudo, readToolingProgram("commands/github-apt-retry-wrapper/exit-0.sh"), {
      mode: 0o755,
    });
    writeFileSync(probe, readToolingProgram("commands/github-apt-retry-wrapper/probe.sh"), {
      mode: 0o755,
    });

    const run = (retries: string, passAfter: string, status: string) => {
      const countFile = path.join(dir, `count-${retries}-${passAfter}-${status}`);
      const result = spawnSync(wrapper, [probe, countFile, passAfter, status], {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          VIZE_CI_APT_RETRIES: retries,
          VIZE_CI_APT_RETRY_DELAY_SECONDS: "0",
        },
      });
      return { count: Number(readFileSync(countFile, "utf8")), status: result.status };
    };

    assert.deepEqual(run("08", "8", "42"), { count: 8, status: 0 });
    assert.deepEqual(run("0", "99", "7"), { count: 1, status: 7 });
    assert.deepEqual(run("2", "99", "23"), { count: 2, status: 23 });
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

test("apt retry wrapper refreshes the package indexes before every retry", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "vize-apt-refresh-"));
  try {
    const bin = path.join(dir, "bin");
    const wrapper = path.join(bin, "vize-ci-apt-retry");
    const probe = path.join(dir, "probe.sh");
    const sudoLog = path.join(dir, "sudo.log");
    mkdirSync(bin);
    writeFileSync(wrapper, retryWrapperSource(), { mode: 0o755 });
    writeFileSync(
      path.join(bin, "sudo"),
      readToolingProgram("commands/github-apt-retry-wrapper/record-sudo.sh"),
      { mode: 0o755 },
    );
    writeFileSync(
      path.join(bin, "apt-get"),
      readToolingProgram("commands/github-apt-retry-wrapper/exit-0.sh"),
      { mode: 0o755 },
    );
    writeFileSync(probe, readToolingProgram("commands/github-apt-retry-wrapper/probe.sh"), {
      mode: 0o755,
    });

    const run = (command: string[], sudoStatus = "0") => {
      writeFileSync(sudoLog, "");
      const result = spawnSync(wrapper, command, {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          VIZE_CI_APT_RETRIES: "3",
          VIZE_CI_APT_RETRY_DELAY_SECONDS: "0",
          VIZE_TEST_SUDO_LOG: sudoLog,
          VIZE_TEST_SUDO_STATUS: sudoStatus,
        },
      });
      return { status: result.status, sudo: readFileSync(sudoLog, "utf8").split("\n") };
    };

    const cleanup = "rm -rf /var/lib/apt/lists/partial /var/cache/apt/archives/partial";
    assert.deepEqual(run([probe, path.join(dir, "install"), "3", "100"]), {
      status: 0,
      sudo: [cleanup, "apt-get update", cleanup, "apt-get update", ""],
    });
    assert.deepEqual(run([probe, path.join(dir, "first-try"), "1", "100"]), {
      status: 0,
      sudo: [""],
    });
    assert.deepEqual(run(["sudo", "apt-get", "update"], "100"), {
      status: 100,
      sudo: ["apt-get update", cleanup, "apt-get update", cleanup, "apt-get update", ""],
    });
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});
