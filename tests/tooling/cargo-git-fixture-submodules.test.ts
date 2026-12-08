import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { git } from "./support/fixture-fetch-test.ts";
import { readToolingProgram } from "./support/program-path.ts";

const fixture = "tests/_fixtures/_git/corpus";
const programs = "fixtures/cargo-git-submodules/";

function initialize(directory: string) {
  mkdirSync(directory, { recursive: true });
  git(directory, ["init", "--initial-branch=main"]);
  git(directory, ["config", "user.name", "Fixture test"]);
  git(directory, ["config", "user.email", "fixture@example.invalid"]);
  git(directory, ["config", "commit.gpgsign", "false"]);
}

function writeProgram(directory: string, target: string, source: string) {
  const file = path.join(directory, target);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, readToolingProgram(programs + source));
}

for (const cli of [false, true]) {
  test(`Cargo skips test fixtures and still fetches required code (git CLI=${cli})`, () => {
    const directory = mkdtempSync(path.join(tmpdir(), "vize-cargo-git-fixtures-"));
    const upstream = path.join(directory, "upstream");
    const source = path.join(directory, "source");
    const consumer = path.join(directory, "consumer");
    const home = path.join(directory, "cargo-home");
    const env = {
      ...process.env,
      CARGO_HOME: home,
      CARGO_TARGET_DIR: path.join(directory, "target"),
      CARGO_NET_GIT_FETCH_WITH_CLI: String(cli),
      CARGO_NET_RETRY: "0",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_ALLOW_PROTOCOL: "file",
      GIT_TERMINAL_PROMPT: "0",
      RUSTC_WRAPPER: "",
      RUSTC_WORKSPACE_WRAPPER: "",
    };
    const cargo = (...args: string[]) =>
      spawnSync("cargo", args, { cwd: consumer, env, encoding: "utf8", timeout: 60_000 });
    try {
      initialize(upstream);
      writeProgram(upstream, "lib.rs", "required.rs");
      git(upstream, ["add", "."]);
      git(upstream, ["commit", "-qm", "Pinned required code"]);
      const pin = git(upstream, ["rev-parse", "HEAD"]);

      initialize(source);
      writeProgram(source, "Cargo.toml", "library.toml");
      writeProgram(source, "src/lib.rs", "library.rs");
      for (const [name, url] of [
        [fixture, pathToFileURL(path.join(directory, "unavailable-corpus")).href],
        ["upstream/required", pathToFileURL(upstream).href],
      ]) {
        git(source, ["config", "-f", ".gitmodules", `submodule.${name}.path`, name]);
        git(source, ["config", "-f", ".gitmodules", `submodule.${name}.url`, url]);
      }
      git(source, ["add", "."]);
      for (const name of [fixture, "upstream/required"])
        git(source, ["update-index", "--add", "--cacheinfo", `160000,${pin},${name}`]);
      git(source, ["commit", "-qm", "Library with optional corpus and required code"]);
      mkdirSync(consumer);
      writeProgram(consumer, "src/main.rs", "consumer.rs");
      const manifest = () =>
        writeFileSync(
          path.join(consumer, "Cargo.toml"),
          readToolingProgram(programs + "consumer.toml.in", {
            LIBRARY_URL: JSON.stringify(pathToFileURL(source).href),
            REVISION: JSON.stringify(git(source, ["rev-parse", "HEAD"])),
          }),
        );
      manifest();
      const baseline = cargo("run", "--quiet");
      assert.notEqual(baseline.status, 0);
      assert.match(baseline.stderr, /failed to update submodule.*corpus/su);

      git(source, ["config", "-f", ".gitmodules", `submodule.${fixture}.update`, "none"]);
      git(source, ["add", ".gitmodules"]);
      git(source, ["commit", "-qm", "Make only the optional corpus opt-in"]);
      manifest();
      const fixed = cargo("run", "--quiet");
      assert.equal(fixed.status, 0, fixed.stderr || fixed.error?.message);
      const metadata = cargo("metadata", "--format-version", "1");
      assert.equal(metadata.status, 0, metadata.stderr);
      const library = JSON.parse(metadata.stdout).packages.find(
        (entry: { name: string }) => entry.name === "fixture_git_library",
      );
      assert(library);
      const checkout = path.dirname(library.manifest_path);
      const optional = path.join(checkout, fixture);
      assert.equal(existsSync(path.join(optional, ".git")), false);
      assert.deepEqual(existsSync(optional) ? readdirSync(optional) : [], []);
      assert.equal(git(path.join(checkout, "upstream/required"), ["rev-parse", "HEAD"]), pin);

      // Maintainers can still hydrate the exact fixture when explicitly asked.
      const maintainer = path.join(directory, "maintainer");
      git(directory, ["clone", "--no-hardlinks", source, maintainer]);
      git(maintainer, ["config", `submodule.${fixture}.url`, pathToFileURL(upstream).href]);
      git(maintainer, ["submodule", "update", "--init", "--checkout", "--", fixture]);
      assert.equal(git(path.join(maintainer, fixture), ["rev-parse", "HEAD"]), pin);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
}
