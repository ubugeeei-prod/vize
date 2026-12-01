import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";

import { toolingProgram, readToolingProgram } from "./support/program-path.ts";
import { automationShellPath, readAutomationPrograms } from "./support/automation-source.ts";
import { parse } from "yaml";
import { withoutGeneratedHeader } from "../../tools/support/ci/generated-header.ts";

const actionPath = path.resolve(".github/actions/setup-rust-script");
const primary =
  "https://github.com/fornwall/rust-script/releases/download/0.34.0/rust-script-x86_64-unknown-linux-gnu.tar.gz";
const alternative = "https://api.github.com/repos/fornwall/rust-script/releases/assets/127872817";
const pin = "0700ecfe6c768c007f3e5a7919f4fedbf0a6727d275a196791f134a1742d4d13";
const timeLimits = ["--connect-timeout", "10", "--max-time", "30"];
const stallLimits = ["--speed-limit", "1", "--speed-time", "5"];
type RunOptions = {
  version?: string;
  extraMember?: boolean;
  original?: boolean;
  primaryStatus?: number;
  primaryHttp?: string;
  apiStatus?: number;
  apiHttp?: string;
  changed?: boolean;
  partial?: boolean;
  jsonBody?: boolean;
  fixtureDigest?: boolean;
  cargoStatus?: number;
};
type ActionStep = { name?: string; run?: string };
const digest = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");

// Real USTAR/gzip bytes; system tar and SHA256 validate the actual extractor.
function archive(entries: [string, string][]) {
  const blocks: Buffer[] = [];
  for (const [name, body] of entries) {
    const bytes = Buffer.from(body),
      header = Buffer.alloc(512);
    header.write(name);
    header.write("0000755\0", 100);
    header.write("0000000\0", 108);
    header.write("0000000\0", 116);
    header.write(bytes.length.toString(8).padStart(11, "0") + "\0", 124);
    header.write("00000000000\0", 136);
    header.fill(32, 148, 156);
    header.write("0", 156);
    header.write("ustar\0", 257);
    header.write("00", 263);
    const sum = header.reduce((a, b) => a + b, 0);
    header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
    blocks.push(header, bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512));
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}
function executable(file: string, source: string) {
  fs.writeFileSync(file, source, { mode: 0o755 });
}
function installScript(original: boolean | undefined) {
  let body = readAutomationPrograms(path.join(actionPath, "action.yml"));
  if (original) {
    const namedFilter = '-f "${BASH_SOURCE[0]%/*}/rust-script-version.sed"';
    const versionFilter = fs
      .readFileSync(path.join(actionPath, "scripts/rust-script-version.sed"), "utf8")
      .trimEnd();
    assert.equal(body.split(namedFilter).length, 3);
    body = body.replaceAll(namedFilter, "'" + versionFilter + "'");
    const replacement = '          "$BASH" "$GITHUB_ACTION_PATH/download-prebuilt.sh" "$archive"';
    assert.equal(body.split(replacement).length, 2);
    body = body.replace(
      replacement,
      [
        "          curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 \\",
        '            --output "$archive" \\',
        '            "' + primary + '"',
      ].join("\n"),
    );
    assert.equal(digest(body), "f07c60eb9030ac17e58f5a325935433cabdde0d949b3314a6ffd8b0c21d06ec1");
  }
  const step = (parse(body) as { runs: { steps: ActionStep[] } }).runs.steps.find(
    (s) => s.name === "Install rust-script",
  );
  assert.ok(step?.run !== undefined);
  if (!original) return automationShellPath(step.run, "setup-rust-script");
  const file = toolingProgram("workflow/original-rust-script-install.sh");
  assert.equal(
    withoutGeneratedHeader(fs.readFileSync(file, "utf8"), "hash"),
    "#!/usr/bin/env bash\n" + step.run.trimEnd() + "\n",
  );
  return file;
}
function run(options: RunOptions = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize rust-script transport "));
  const bin = path.join(root, "bin"),
    temporary = path.join(root, "temporary");
  const cargoHome = path.join(root, "cargo");
  fs.mkdirSync(bin);
  fs.mkdirSync(temporary);
  const runner = readToolingProgram("commands/setup-rust-script-transport/runner.sh", {
    VERSION: options.version ?? "0.34.0",
  });
  const entries: [string, string][] = [["rust-script", runner]];
  if (options.extraMember) entries.push(["extra", "unowned"]);
  const bytes = archive(entries),
    bad = Buffer.from(bytes);
  bad[bad.length - 1] ^= 1;
  fs.writeFileSync(path.join(root, "fixture.tar.gz"), bytes);
  fs.writeFileSync(path.join(root, "fixture-runner"), runner, { mode: 0o755 });
  fs.writeFileSync(path.join(root, "changed.tar.gz"), bad);
  fs.writeFileSync(path.join(root, "partial.tar.gz"), bytes.subarray(0, 7));
  fs.writeFileSync(path.join(root, "json.tar.gz"), "{}");
  executable(
    path.join(bin, "curl"),
    readToolingProgram("commands/setup-rust-script-transport/curl.sh"),
  );
  // The production pin is asserted before a benign Mac-only extractor fixture
  // substitutes its own full digest. No downloaded Linux runner is executed.
  executable(
    path.join(bin, "bash"),
    readToolingProgram("commands/setup-rust-script-transport/bash.sh"),
  );
  executable(
    path.join(bin, "cargo"),
    readToolingProgram("commands/setup-rust-script-transport/cargo.sh"),
  );
  executable(
    path.join(bin, "tar"),
    readToolingProgram("commands/setup-rust-script-transport/tar.sh"),
  );
  const script = installScript(options.original);
  const result = spawnSync("/bin/bash", [script], {
    encoding: "utf8",
    timeout: 30_000,
    env: {
      ...process.env,
      PATH: bin + ":/usr/bin:/bin:/sbin",
      RUNNER_OS: "Linux",
      RUNNER_ARCH: "X64",
      RUNNER_TEMP: temporary,
      CARGO_HOME: cargoHome,
      GITHUB_ACTION_PATH: actionPath,
      GITHUB_PATH: path.join(root, "github-path"),
      PRIMARY_URL: primary,
      API_URL: alternative,
      PRIMARY_STATUS: String(options.primaryStatus ?? 22),
      PRIMARY_HTTP: options.primaryHttp ?? "503",
      API_STATUS: String(options.apiStatus ?? 0),
      API_HTTP: options.apiHttp ?? "200",
      API_BODY: path.join(
        root,
        options.changed
          ? "changed.tar.gz"
          : options.partial
            ? "partial.tar.gz"
            : options.jsonBody
              ? "json.tar.gz"
              : "fixture.tar.gz",
      ),
      FIXTURE_ARCHIVE: path.join(root, "fixture.tar.gz"),
      FIXTURE_SHA: digest(bytes),
      FIXTURE_DIGEST: String(options.fixtureDigest ?? true),
      EXTRACTOR: path.join(actionPath, "extract-prebuilt.sh"),
      PRODUCTION_PIN: pin,
      CURL_COUNT: path.join(root, "curl.count"),
      CURL_LOG: path.join(root, "curl.log"),
      HELPER_LOG: path.join(root, "helper.log"),
      RUNNER_LOG: path.join(root, "runner.log"),
      CARGO_LOG: path.join(root, "cargo.log"),
      CARGO_STATUS: String(options.cargoStatus ?? 73),
      FIXTURE_RUNNER: path.join(root, "fixture-runner"),
      TAR_LOG: path.join(root, "tar.log"),
    },
  });
  const read = (name: string) =>
    fs.existsSync(path.join(root, name)) ? fs.readFileSync(path.join(root, name), "utf8") : "";
  const calls = Array.from({ length: Number(read("curl.count")) }, (_, i) =>
    read("curl.log." + (i + 1))
      .trimEnd()
      .split("\n"),
  );
  return { root, temporary, cargoHome, runner, result, read, calls };
}
type Run = ReturnType<typeof run>;
function retained(run: Run, count: number) {
  assert.equal(run.result.error, undefined);
  assert.equal(run.result.signal, null);
  assert.equal(run.calls.length, count);
  assert.equal(run.read("cargo.log"), "");
  assert.deepEqual(fs.readdirSync(run.temporary), []);
  const primaryCount = count === 3 ? 2 : 1;
  for (const call of run.calls.slice(0, primaryCount)) {
    assert.equal(call.at(-1), primary);
    assert.deepEqual(call.slice(0, 7), [
      "--fail",
      "--silent",
      "--show-error",
      "--location",
      "--proto",
      "=https",
      "--tlsv1.2",
    ]);
    assert.deepEqual(call.slice(-3), ["--write-out", "%{http_code}", primary]);
  }
  if (count > primaryCount) {
    const output = run.calls[0][run.calls[0].indexOf("--output") + 1];
    assert.deepEqual(run.calls.at(-1), [
      "--fail",
      "--silent",
      "--show-error",
      "--location",
      "--proto",
      "=https",
      "--tlsv1.2",
      ...timeLimits,
      ...stallLimits,
      "--retry",
      "5",
      "--retry-all-errors",
      "--retry-delay",
      "1",
      "--header",
      "Accept: application/octet-stream",
      "--header",
      "X-GitHub-Api-Version: 2022-11-28",
      "--output",
      output,
      alternative,
    ]);
  }
}
function accepted(run: Run, count: number) {
  retained(run, count);
  assert.equal(run.result.status, 0, run.result.stderr);
  assert.equal(fs.readFileSync(path.join(run.cargoHome, "bin/rust-script"), "utf8"), run.runner);
  assert.equal(fs.statSync(path.join(run.cargoHome, "bin/rust-script")).mode & 0o777, 0o755);
  assert.equal(run.read("github-path"), run.cargoHome + "/bin\n");
  assert.equal(run.read("helper.log").trimEnd().split("\n").at(-1), pin);
}
function sourceFallback(run: Run, expectedStatus: number) {
  assert.equal(run.result.error, undefined);
  assert.equal(run.result.signal, null);
  assert.equal(run.result.status, expectedStatus, run.result.stderr);
  assert.equal(run.read("cargo.log"), "install rust-script --version 0.34.0 --locked --force\n");
  assert.match(run.result.stderr, /deferring to source install/);
}
function withRun(options: RunOptions, verify: (observed: Run) => void) {
  const observed = run(options);
  try {
    verify(observed);
  } finally {
    fs.rmSync(observed.root, { recursive: true, force: true });
  }
}
void test("the entire original action refuses all four 5xx before extraction", () => {
  for (const http of ["500", "502", "503", "504"]) {
    withRun({ primaryHttp: http, original: true }, (observed) => {
      assert.equal(observed.result.status, 22);
      assert.equal(observed.result.error, undefined);
      assert.equal(observed.result.signal, null);
      assert.equal(observed.calls.length, 1);
      assert.equal(observed.calls[0].at(-1), primary);
      for (const name of ["helper.log", "runner.log", "cargo.log", "github-path"])
        assert.equal(observed.read(name), "");
      assert.deepEqual(fs.readdirSync(observed.temporary), []);
    });
  }
});
for (const http of ["500", "502", "503", "504", "618"]) {
  void test("only curl22 HTTP" + http + " uses one same-byte API route", () => {
    withRun({ primaryHttp: http }, (observed) => {
      accepted(observed, 2);
      assert.match(observed.result.stderr, /curl fixture: original failure 22 HTTP/);
      assert(observed.result.stderr.includes("HTTP=" + http + " URL=" + primary));
    });
  });
}
void test("primary HTTP200 never requests the alternative", () => {
  withRun({ primaryStatus: 0, primaryHttp: "200" }, (observed) => {
    accepted(observed, 1);
    assert.equal(observed.result.stderr, "");
  });
});
void test("HTTP authentication, missing asset and rate limiting keep original failure", () => {
  for (const http of ["401", "403", "404", "429"]) {
    withRun({ primaryHttp: http }, (observed) => {
      retained(observed, 1);
      assert.equal(observed.result.status, 22);
      assert.equal(observed.read("helper.log"), "");
      assert.equal(observed.read("runner.log"), "");
      assert(observed.result.stderr.includes("original failure 22 HTTP " + http));
    });
  }
});
void test("two recoverable transport stalls use one same-byte API route", () => {
  for (const [primaryStatus, primaryHttp] of [
    [7, "000"],
    [18, "200"],
    [28, "000"],
    [28, "200"],
    [52, "000"],
    [55, "000"],
    [55, "200"],
    [56, "000"],
    [56, "200"],
  ] as const) {
    withRun({ primaryStatus, primaryHttp }, (observed) => {
      accepted(observed, 3);
      assert.match(observed.result.stderr, /attempt=1/);
      assert.match(observed.result.stderr, /attempt=2/);
    });
  }
});
void test("unsupported transport and TLS failures never recover", () => {
  for (const status of [35, 60, 77]) {
    withRun({ primaryStatus: status, primaryHttp: "000" }, (observed) => {
      retained(observed, 1);
      assert.equal(observed.result.status, status);
      assert.equal(observed.read("helper.log"), "");
      assert.equal(observed.read("runner.log"), "");
    });
  }
});
void test("missing and malformed HTTP status cannot enter recovery", () => {
  for (const http of ["", "000", "503\n", "HTTP503", "503503"]) {
    withRun({ primaryHttp: http }, (observed) => {
      retained(observed, 1);
      assert.equal(observed.result.status, 22);
      assert.equal(observed.read("helper.log"), "");
      assert.equal(observed.read("runner.log"), "");
    });
  }
});
void test("API failures defer to the pinned crates.io source install", () => {
  for (const [apiStatus, apiHttp] of [
    [22, "500"],
    [22, "403"],
    [28, "000"],
  ] as const) {
    withRun({ apiStatus, apiHttp }, (observed) => {
      assert.equal(observed.calls.length, 2);
      sourceFallback(observed, 73);
      assert.equal(observed.read("helper.log"), "");
      assert.equal(observed.read("runner.log"), "");
    });
  }
});
void test("a pinned source install completes when both release routes stall", () => {
  withRun({ apiStatus: 28, apiHttp: "000", cargoStatus: 0 }, (observed) => {
    assert.equal(observed.calls.length, 2);
    sourceFallback(observed, 0);
    assert.equal(
      fs.readFileSync(path.join(observed.cargoHome, "bin/rust-script"), "utf8"),
      observed.runner,
    );
    assert.equal(observed.read("github-path"), observed.cargoHome + "/bin\n");
  });
});
void test("changed or partial API bodies refuse full SHA before tar or execution", () => {
  for (const options of [
    { changed: true },
    { partial: true },
    { jsonBody: true },
    { fixtureDigest: false },
  ]) {
    withRun(options, (observed) => {
      retained(observed, 2);
      assert.notEqual(observed.result.status, 0);
      assert.match(observed.result.stderr, /archive digest mismatch/);
      assert.equal(observed.read("tar.log"), "");
      assert.equal(observed.read("runner.log"), "");
      assert.equal(observed.read("github-path"), "");
      assert.equal(observed.read("helper.log").trimEnd().split("\n").at(-1), pin);
    });
  }
});
void test("an authenticated whole body with an extra member keeps original refusal", () => {
  withRun({ extraMember: true }, (observed) => {
    retained(observed, 2);
    assert.notEqual(observed.result.status, 0);
    assert.match(observed.result.stderr, /expected only the rust-script archive member/);
    assert.equal(observed.read("runner.log"), "");
    assert.equal(observed.read("github-path"), "");
  });
});
void test("API success still requires the original installed version", () => {
  withRun({ version: "0.33.0" }, (observed) => {
    retained(observed, 2);
    assert.notEqual(observed.result.status, 0);
    assert.match(observed.result.stderr, /expected rust-script 0\.34\.0/);
    assert.equal(observed.read("helper.log").trimEnd().split("\n").at(-1), pin);
  });
});
