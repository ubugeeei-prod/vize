import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { test } from "node:test";

import {
  inspectFixture,
  readPinnedFixtures,
  selectFixtures,
} from "../../tools/support/compat/fixtures/fixture-fetch.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const script = path.join(root, "tools/support/compat/fixtures/fixture-fetch.ts");

function writeJson(filePath: string, value: unknown): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function writeManifests(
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

function git(cwd: string, args: readonly string[]): string {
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

function initializeUpstream(directory: string): { pinned: string; later: string } {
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

function runFixtureFetch(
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

test("the manifests collapse logical project aliases into unique pinned checkouts", () => {
  const fixtures = readPinnedFixtures();
  assert.equal(fixtures.length, 149);
  const primevue = fixtures.find((fixture) => fixture.id === "primevue");
  assert.ok(primevue);
  assert.deepEqual(primevue.aliases, ["primevue", "primevue-volt", "primevue-showcase"]);
  assert.deepEqual(
    selectFixtures(fixtures, "primevue-volt,primevue-showcase").map((fixture) => fixture.id),
    ["primevue"],
  );
  assert.ok(fixtures.some((fixture) => fixture.id === "vue-benchmarks"));
});

test("fetch materializes the pinned revision and a repeated run does not contact upstream", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-fixture-fetch-"));
  try {
    const upstream = path.join(directory, "upstream");
    const consumer = path.join(directory, "consumer");
    const { pinned, later } = initializeUpstream(upstream);
    mkdirSync(consumer, { recursive: true });
    writeManifests(consumer, pathToFileURL(upstream).href, pinned);

    const first = runFixtureFetch(consumer, [
      "fetch",
      "--fixtures",
      "consumer-fixture",
      "--jobs",
      "1",
    ]);
    assert.equal(first.status, 0, first.stderr || first.stdout);
    const fixture = path.join(consumer, "tests/_fixtures/_git/consumer-fixture");
    assert.equal(git(fixture, ["rev-parse", "HEAD"]), pinned);
    assert.equal(
      readFileSync(path.join(fixture, "fixture.vue"), "utf8"),
      "<template>original fixture</template>\n",
    );
    assert.notEqual(git(fixture, ["rev-parse", "HEAD"]), later);

    // Once the checkout matches the pin there is no fetch at all: removing the
    // upstream cannot break the second run, which proves idempotence offline.
    renameSync(upstream, `${upstream}.moved`);
    const second = runFixtureFetch(consumer, [
      "fetch",
      "--fixtures",
      "consumer-fixture",
      "--jobs",
      "1",
    ]);
    assert.equal(second.status, 0, second.stderr || second.stdout);
    assert.match(second.stdout, /current consumer-fixture/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("fetch repairs a drifted fixture checkout back to the manifest pin", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-fixture-fetch-drift-"));
  try {
    const upstream = path.join(directory, "upstream");
    const consumer = path.join(directory, "consumer");
    const { pinned, later } = initializeUpstream(upstream);
    mkdirSync(consumer, { recursive: true });
    writeManifests(consumer, pathToFileURL(upstream).href, pinned);

    const first = runFixtureFetch(consumer, [
      "fetch",
      "--fixtures",
      "consumer-fixture",
      "--jobs",
      "1",
    ]);
    assert.equal(first.status, 0, first.stderr || first.stdout);
    const fixture = path.join(consumer, "tests/_fixtures/_git/consumer-fixture");
    assert.notEqual(git(fixture, ["rev-parse", "HEAD"]), later);
    git(fixture, ["config", "user.name", "Fixture test"]);
    git(fixture, ["config", "user.email", "fixture@example.invalid"]);
    writeFileSync(path.join(fixture, "fixture.vue"), "<template>local drift</template>\n");
    git(fixture, ["commit", "-qam", "Local drift"]);
    assert.equal(
      inspectFixture(consumer, selectFixtures(readPinnedFixtures(consumer), "consumer-fixture")[0]!)
        .state,
      "drifted",
    );

    const repaired = runFixtureFetch(consumer, [
      "fetch",
      "--fixtures",
      "consumer-fixture",
      "--jobs",
      "1",
    ]);
    assert.equal(repaired.status, 0, repaired.stderr || repaired.stdout);
    assert.equal(git(fixture, ["rev-parse", "HEAD"]), pinned);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("recursive fetch hydrates submodule inputs inside the pinned upstream checkout", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-fixture-fetch-recursive-"));
  try {
    const nested = path.join(directory, "nested-upstream");
    mkdirSync(nested, { recursive: true });
    git(nested, ["init", "--initial-branch=main"]);
    git(nested, ["config", "user.name", "Fixture test"]);
    git(nested, ["config", "user.email", "fixture@example.invalid"]);
    writeFileSync(path.join(nested, "nested.txt"), "pinned nested input\n");
    git(nested, ["add", "nested.txt"]);
    git(nested, ["commit", "-qm", "Nested fixture"]);
    const nestedPin = git(nested, ["rev-parse", "HEAD"]);
    writeFileSync(path.join(nested, "nested.txt"), "later nested input\n");
    git(nested, ["commit", "-qam", "Later nested input"]);
    assert.notEqual(git(nested, ["rev-parse", "HEAD"]), nestedPin);

    const upstream = path.join(directory, "upstream");
    mkdirSync(upstream, { recursive: true });
    git(upstream, ["init", "--initial-branch=main"]);
    git(upstream, ["config", "user.name", "Fixture test"]);
    git(upstream, ["config", "user.email", "fixture@example.invalid"]);
    writeFileSync(path.join(upstream, "fixture.vue"), "<template>recursive fixture</template>\n");
    writeFileSync(
      path.join(upstream, ".gitmodules"),
      `[submodule "nested"]\n\tpath = nested\n\turl = ${pathToFileURL(nested).href}\n\tupdate = none\n`,
    );
    git(upstream, ["add", "fixture.vue", ".gitmodules"]);
    git(upstream, ["update-index", "--add", "--cacheinfo", `160000,${nestedPin},nested`]);
    git(upstream, ["commit", "-qm", "Pinned recursive fixture"]);
    const pinned = git(upstream, ["rev-parse", "HEAD"]);

    const consumer = path.join(directory, "consumer");
    mkdirSync(consumer, { recursive: true });
    writeManifests(consumer, pathToFileURL(upstream).href, pinned);
    const fetched = runFixtureFetch(consumer, [
      "fetch",
      "--recursive",
      "--fixtures",
      "consumer-fixture",
      "--jobs",
      "1",
    ]);
    assert.equal(fetched.status, 0, fetched.stderr || fetched.stdout);
    const nestedCheckout = path.join(consumer, "tests/_fixtures/_git/consumer-fixture/nested");
    assert.equal(git(nestedCheckout, ["rev-parse", "HEAD"]), nestedPin);
    assert.equal(
      readFileSync(path.join(nestedCheckout, "nested.txt"), "utf8"),
      "pinned nested input\n",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("failed recursive hydration cleans partial nested worktrees so a retry can run", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-fixture-fetch-retry-"));
  try {
    const nested = path.join(directory, "nested-upstream");
    mkdirSync(nested, { recursive: true });
    git(nested, ["init", "--initial-branch=main"]);
    git(nested, ["config", "user.name", "Fixture test"]);
    git(nested, ["config", "user.email", "fixture@example.invalid"]);
    writeFileSync(path.join(nested, "nested.txt"), "remote tip\n");
    git(nested, ["add", "nested.txt"]);
    git(nested, ["commit", "-qm", "Nested tip"]);
    const nestedPin = git(nested, [
      "commit-tree",
      "4b825dc642cb6eb9a060e54bf8d69288fbee4904",
      "-m",
      "Unreferenced nested pin",
    ]);
    git(nested, ["config", "uploadpack.allowAnySHA1InWant", "false"]);

    const upstream = path.join(directory, "upstream");
    mkdirSync(upstream, { recursive: true });
    git(upstream, ["init", "--initial-branch=main"]);
    git(upstream, ["config", "user.name", "Fixture test"]);
    git(upstream, ["config", "user.email", "fixture@example.invalid"]);
    writeFileSync(
      path.join(upstream, ".gitmodules"),
      `[submodule "nested"]\n\tpath = nested\n\turl = ${pathToFileURL(nested).href}\n`,
    );
    git(upstream, ["add", ".gitmodules"]);
    git(upstream, ["update-index", "--add", "--cacheinfo", `160000,${nestedPin},nested`]);
    git(upstream, ["commit", "-qm", "Pinned recursive fixture"]);
    const pinned = git(upstream, ["rev-parse", "HEAD"]);

    const consumer = path.join(directory, "consumer");
    mkdirSync(consumer, { recursive: true });
    writeManifests(consumer, pathToFileURL(upstream).href, pinned);
    const protocolV0 = {
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "protocol.version",
      GIT_CONFIG_VALUE_0: "0",
    };
    const args = ["fetch", "--recursive", "--fixtures", "consumer-fixture", "--jobs", "1"];
    const first = runFixtureFetch(consumer, args, protocolV0);
    assert.equal(first.status, 1);
    assert.match(first.stdout, /invalid consumer-fixture/);
    const fixture = path.join(consumer, "tests/_fixtures/_git/consumer-fixture");
    assert.equal(git(fixture, ["status", "--porcelain=v1", "--untracked-files=all"]), "");

    const retry = runFixtureFetch(consumer, args, protocolV0);
    assert.equal(retry.status, 1);
    assert.match(retry.stdout, /invalid consumer-fixture/);
    assert.doesNotMatch(retry.stdout, /foreign consumer-fixture/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("dirty pinned checkouts are refused without discarding local edits", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-fixture-fetch-dirty-"));
  try {
    const upstream = path.join(directory, "upstream");
    const consumer = path.join(directory, "consumer");
    const { pinned } = initializeUpstream(upstream);
    mkdirSync(consumer, { recursive: true });
    writeManifests(consumer, pathToFileURL(upstream).href, pinned);
    const first = runFixtureFetch(consumer, [
      "fetch",
      "--fixtures",
      "consumer-fixture",
      "--jobs",
      "1",
    ]);
    assert.equal(first.status, 0, first.stderr || first.stdout);
    const fixture = path.join(consumer, "tests/_fixtures/_git/consumer-fixture");
    writeFileSync(path.join(fixture, "fixture.vue"), "<template>local edit</template>\n");
    const second = runFixtureFetch(consumer, [
      "fetch",
      "--fixtures",
      "consumer-fixture",
      "--jobs",
      "1",
    ]);
    assert.equal(second.status, 1);
    assert.match(second.stdout, /foreign consumer-fixture/);
    assert.equal(
      readFileSync(path.join(fixture, "fixture.vue"), "utf8"),
      "<template>local edit</template>\n",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("symlinked fixture paths are refused before any write outside the workspace", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-fixture-fetch-link-"));
  try {
    const upstream = path.join(directory, "upstream");
    const consumer = path.join(directory, "consumer");
    const outside = path.join(directory, "outside");
    const { pinned } = initializeUpstream(upstream);
    mkdirSync(consumer, { recursive: true });
    mkdirSync(outside, { recursive: true });
    writeManifests(consumer, pathToFileURL(upstream).href, pinned);
    const fixture = path.join(consumer, "tests/_fixtures/_git/consumer-fixture");
    mkdirSync(path.dirname(fixture), { recursive: true });
    symlinkSync(outside, fixture);
    const fetched = runFixtureFetch(consumer, [
      "fetch",
      "--fixtures",
      "consumer-fixture",
      "--jobs",
      "1",
    ]);
    assert.equal(fetched.status, 1);
    assert.match(fetched.stdout, /crosses a symlink/);
    assert.equal(readFileSync(path.join(upstream, "fixture.vue"), "utf8").length > 0, true);
    assert.equal(
      spawnSync("test", ["-e", path.join(outside, ".git")]).status,
      1,
      "the external directory must not become a Git checkout",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("foreign fixture content is reported and never overwritten", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-fixture-fetch-foreign-"));
  try {
    const upstream = path.join(directory, "upstream");
    const consumer = path.join(directory, "consumer");
    const { pinned } = initializeUpstream(upstream);
    mkdirSync(consumer, { recursive: true });
    writeManifests(consumer, pathToFileURL(upstream).href, pinned);

    const fixture = path.join(consumer, "tests/_fixtures/_git/consumer-fixture");
    mkdirSync(fixture, { recursive: true });
    writeFileSync(path.join(fixture, "keep.txt"), "not a checkout\n");
    const status = runFixtureFetch(consumer, ["status", "--fixtures", "consumer-fixture"]);
    assert.equal(status.status, 1);
    assert.match(status.stdout, /foreign consumer-fixture/);

    const fetched = runFixtureFetch(consumer, [
      "fetch",
      "--fixtures",
      "consumer-fixture",
      "--jobs",
      "1",
    ]);
    assert.equal(fetched.status, 1);
    assert.equal(readFileSync(path.join(fixture, "keep.txt"), "utf8"), "not a checkout\n");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("plain directories inside a git consumer stay foreign and untouched", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-fixture-fetch-parent-"));
  try {
    const upstream = path.join(directory, "upstream");
    const consumer = path.join(directory, "consumer");
    const { pinned } = initializeUpstream(upstream);
    mkdirSync(consumer, { recursive: true });
    writeManifests(consumer, pathToFileURL(upstream).href, pinned);
    // Git discovers enclosing checkouts, so a consumer that is itself a repository
    // must not turn plain directories into apparent drifted fixtures.
    git(consumer, ["init", "-q", "--initial-branch=main"]);
    git(consumer, ["config", "user.name", "Fixture test"]);
    git(consumer, ["config", "user.email", "fixture@example.invalid"]);
    git(consumer, ["add", "."]);
    git(consumer, ["commit", "-qm", "consumer root"]);

    const fixture = path.join(consumer, "tests/_fixtures/_git/consumer-fixture");
    mkdirSync(fixture, { recursive: true });
    writeFileSync(path.join(fixture, "fixture.vue"), "<template>colliding name</template>\n");
    const pins = readPinnedFixtures(consumer);
    const fixturePin = selectFixtures(pins, "consumer-fixture")[0]!;
    assert.equal(inspectFixture(consumer, fixturePin).state, "foreign");

    const fetched = runFixtureFetch(consumer, [
      "fetch",
      "--fixtures",
      "consumer-fixture",
      "--jobs",
      "1",
    ]);
    assert.equal(fetched.status, 1);
    assert.match(fetched.stdout, /foreign consumer-fixture/);
    assert.equal(
      readFileSync(path.join(fixture, "fixture.vue"), "utf8"),
      "<template>colliding name</template>\n",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a fixture repository without commits stays retryable", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-fixture-fetch-unborn-"));
  try {
    const upstream = path.join(directory, "upstream");
    const consumer = path.join(directory, "consumer");
    const { pinned } = initializeUpstream(upstream);
    mkdirSync(consumer, { recursive: true });
    writeManifests(consumer, pathToFileURL(upstream).href, pinned);

    const fixture = path.join(consumer, "tests/_fixtures/_git/consumer-fixture");
    mkdirSync(fixture, { recursive: true });
    git(fixture, ["init", "-q", "--initial-branch=main"]);
    const pins = readPinnedFixtures(consumer);
    const fixturePin = selectFixtures(pins, "consumer-fixture")[0]!;
    assert.equal(inspectFixture(consumer, fixturePin).state, "missing");

    const fetched = runFixtureFetch(consumer, [
      "fetch",
      "--fixtures",
      "consumer-fixture",
      "--jobs",
      "1",
    ]);
    assert.equal(fetched.status, 0, fetched.stderr || fetched.stdout);
    assert.equal(git(fixture, ["rev-parse", "HEAD"]), pinned);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("fixture-fetch refuses an unborn checkout holding local work", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-fixture-fetch-unborn-dirty-"));
  try {
    const upstream = path.join(directory, "upstream");
    const consumer = path.join(directory, "consumer");
    const { pinned } = initializeUpstream(upstream);
    mkdirSync(consumer, { recursive: true });
    writeManifests(consumer, pathToFileURL(upstream).href, pinned);

    const fixture = path.join(consumer, "tests/_fixtures/_git/consumer-fixture");
    mkdirSync(fixture, { recursive: true });
    git(fixture, ["init", "-q", "--initial-branch=main"]);
    writeFileSync(path.join(fixture, "uncommitted.txt"), "local work");
    const pins = readPinnedFixtures(consumer);
    const fixturePin = selectFixtures(pins, "consumer-fixture")[0]!;
    assert.equal(inspectFixture(consumer, fixturePin).state, "foreign");

    const fetched = runFixtureFetch(consumer, [
      "fetch",
      "--fixtures",
      "consumer-fixture",
      "--jobs",
      "1",
    ]);
    assert.notEqual(fetched.status, 0);
    assert.equal(readFileSync(path.join(fixture, "uncommitted.txt"), "utf8"), "local work");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("an uninspectable unborn checkout is invalid and never overwritten", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-fixture-fetch-unborn-invalid-"));
  try {
    const upstream = path.join(directory, "upstream");
    const consumer = path.join(directory, "consumer");
    const { pinned } = initializeUpstream(upstream);
    mkdirSync(consumer, { recursive: true });
    writeManifests(consumer, pathToFileURL(upstream).href, pinned);

    const fixture = path.join(consumer, "tests/_fixtures/_git/consumer-fixture");
    mkdirSync(fixture, { recursive: true });
    git(fixture, ["init", "-q", "--initial-branch=main"]);
    writeFileSync(path.join(fixture, "fixture.vue"), "local work");
    writeFileSync(path.join(fixture, ".git/index"), "not a git index");
    const pins = readPinnedFixtures(consumer);
    const fixturePin = selectFixtures(pins, "consumer-fixture")[0]!;
    assert.equal(inspectFixture(consumer, fixturePin).state, "invalid");

    const fetched = runFixtureFetch(consumer, [
      "fetch",
      "--fixtures",
      "consumer-fixture",
      "--jobs",
      "1",
    ]);
    assert.notEqual(fetched.status, 0);
    assert.match(fetched.stdout, /invalid consumer-fixture/);
    assert.equal(readFileSync(path.join(fixture, "fixture.vue"), "utf8"), "local work");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
