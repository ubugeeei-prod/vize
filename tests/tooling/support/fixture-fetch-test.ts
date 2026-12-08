import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const script = path.join(root, "tools/support/compat/fixtures/fixture-fetch.ts");

export function writeJson(filePath: string, value: unknown): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

export function writeManifests(
  consumer: string,
  repository: string,
  revision: string,
  fixturePath = "tests/_fixtures/_git/consumer-fixture",
): void {
  writeJson(path.join(consumer, "tests/_fixtures/vue-ecosystem-fixtures.json"), {
    schemaVersion: 8,
    projects: [
      {
        id: "consumer-fixture",
        fixturePath,
        repository,
        revision,
      },
    ],
  });
  writeJson(path.join(consumer, "tests/_fixtures/vue-benchmarks-upstream.json"), {
    fixturePath: "tests/_fixtures/_git/consumer-benchmarks",
    repository,
    revision,
  });
}

export function git(cwd: string, args: readonly string[]): string {
  const result = spawnSync("git", [...args], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      LANG: "C",
      LC_ALL: "C",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_ALLOW_PROTOCOL: "file",
    },
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
}

export function initializeUpstream(directory: string): { pinned: string; later: string } {
  mkdirSync(directory, { recursive: true });
  git(directory, ["init", "--initial-branch=main"]);
  git(directory, ["config", "user.name", "Fixture test"]);
  git(directory, ["config", "user.email", "fixture@example.invalid"]);
  git(directory, ["config", "commit.gpgsign", "false"]);
  writeFileSync(path.join(directory, "fixture.vue"), "<template>original fixture</template>\n");
  git(directory, ["add", "fixture.vue"]);
  git(directory, ["commit", "-qm", "Original fixture"]);
  const pinned = git(directory, ["rev-parse", "HEAD"]);
  writeFileSync(path.join(directory, "fixture.vue"), "<template>later upstream</template>\n");
  git(directory, ["commit", "-qam", "Later upstream fixture"]);
  const later = git(directory, ["rev-parse", "HEAD"]);
  assert.notEqual(later, pinned);
  return { pinned, later };
}

export function runFixtureFetch(
  consumer: string,
  args: readonly string[],
  extraEnv: Record<string, string> = {},
) {
  return spawnSync(process.execPath, [script, ...args, "--root", consumer], {
    encoding: "utf8",
    env: {
      ...process.env,
      LANG: "C",
      LC_ALL: "C",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_ALLOW_PROTOCOL: "file",
      ...extraEnv,
    },
  });
}
