import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { authenticateCargoConfigSearch, callbackCases, callbackControls, SOURCE_CARGO_CONFIG_SHA, u64, validateGlobalCargoConfig } from "./patina-directive-callback.ts";
import { object, sha256 } from "./patina-profile-support.ts";
import { STRACE_REINSTALL_ARGV, validateIncludedHeaders, validateToolPackageVersions } from "./patina-directive-valgrind.ts";
const cases = callbackCases();
const packet = () => cases.map((row) => ({ d: row.d, n: row.n, total: row.total, work: row.work, metadata: row.metadata, executions: "1" }));
const stdout = (rows: unknown[]) => rows.map((row) => "CONTROL " + JSON.stringify(row)).join("\n") + "\n";
test("all ten source-pinned callback cases reconcile actual work and getters", () => { assert.equal(callbackControls(stdout(packet())).length, 10); });
test("canonical u64 strings preserve values above JavaScript integer precision", () => { assert.equal(u64("18446744073709551615"), "18446744073709551615"); for (const bad of [1, "01", "-1", "1.0", "18446744073709551616"]) assert.throws(() => u64(bad)); });
test("missing reordered duplicated and false callback packets refuse", () => {
  const original = packet(); assert.throws(() => callbackControls(stdout(original.slice(1)))); assert.throws(() => callbackControls(stdout([...original].reverse()))); assert.throws(() => callbackControls(stdout([...original, original[0]])));
  for (const change of [{ executions: "0" }, { work: ["1", "0", "0", "0"] }, { metadata: [0, 0, 0, 0, 1] }, { total: 1 }, { unexpected: true }]) assert.throws(() => callbackControls(stdout(original.map((row, i) => i === 0 ? { ...row, ...change } : row))));
});
const wild = "/controlled/runner-temp/wild-install/wild";
const globalConfig = ["gnu", "musl"].map((libc) => `# Added by wild GitHub Action\n[target.x86_64-unknown-linux-${libc}]\nlinker = "clang"\nrustflags = ["-Clink-arg=--ld-path=${wild}"]\n`).join("\n");
test("whole global config admits only the generated GNU then MUSL Wild blocks", () => {
  validateGlobalCargoConfig(globalConfig, wild); validateGlobalCargoConfig("\n \n" + globalConfig + "\n", wild);
  for (const changed of [globalConfig.replace("gnu", "changed"), globalConfig + globalConfig, globalConfig + "# unknown comment\n", globalConfig.replace(wild, "/other/wild")]) assert.throws(() => validateGlobalCargoConfig(changed, wild));
});
for (const [name, extra] of [
  ["build rustc override", '[build]\nrustc = "other-rustc"\n'],
  ["matching cfg(unix) flags", `[target.'cfg(unix)']\nrustflags = ["-C", "target-cpu=native"]\n`],
  ["environment flag injection", '[env]\nRUSTFLAGS = ""\n'],
  ["global release profile override", '[profile.release]\nlto = "off"\n'],
] as const) test(`whole global config refuses ${name} without projecting other blocks away`, () => assert.throws(() => validateGlobalCargoConfig(globalConfig + extra, wild)));
function configFixture() {
  const directory = mkdtempSync(join(tmpdir(), "patina-cargo-search-")), root = join(directory, "intermediate/driver"), source = join(root, "measurement-source"), home = join(directory, ".cargo");
  const bytes = readFileSync(new URL("../../../.cargo/config.toml", import.meta.url)); assert.equal(sha256(bytes), SOURCE_CARGO_CONFIG_SHA);
  for (const path of [join(root, ".cargo/config.toml"), join(source, ".cargo/config.toml"), join(home, "config.toml")]) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, path.startsWith(home) ? globalConfig : bytes); }
  return { directory, root, source, home };
}
test("Cargo search binds actual source/driver files and recognizes the already-bound home ancestor", () => {
  const fixture = configFixture();
  try { const result = authenticateCargoConfigSearch(fixture.root, fixture.source, fixture.home, wild); assert(result.files.some((file) => file.kind === "global")); assert(result.files.every((file) => file.kind !== "unknown")); assert.equal(readFileSync(join(fixture.home, "config.toml"), "utf8"), globalConfig); }
  finally { rmSync(fixture.directory, { recursive: true }); }
});
test("unknown ancestor configs including legacy files and a symlink to known home config stay refused and retained", () => {
  for (const name of ["config.toml", "config", "symlink"]) {
    const fixture = configFixture();
    try {
      const path = join(fixture.directory, "intermediate/.cargo", name === "symlink" ? "config.toml" : name); mkdirSync(dirname(path), { recursive: true });
      if (name === "symlink") symlinkSync(join(fixture.home, "config.toml"), path); else writeFileSync(path, '[build]\nrustc = "foreign-compiler"\n');
      assert.throws(() => authenticateCargoConfigSearch(fixture.root, fixture.source, fixture.home, wild), /unknown ancestor\/legacy Cargo config/u);
      const raw = object(JSON.parse(readFileSync(join(fixture.root, "patina-directive-performance/cargo-config-search-0.json"), "utf8"))); assert(Array.isArray(raw.files)); assert(raw.files.some((file) => object(file).kind === "unknown" && object(file).path === path));
    } finally { rmSync(fixture.directory, { recursive: true }); }
  }
});
test("source or driver config bytes cannot borrow the known source path", () => {
  for (const side of ["root", "source"] as const) {
    const fixture = configFixture();
    try { writeFileSync(join(fixture[side], ".cargo/config.toml"), '[profile.release]\nlto = "thin"\n'); assert.throws(() => authenticateCargoConfigSearch(fixture.root, fixture.source, fixture.home, wild), /source\/driver Cargo config differs/u); }
    finally { rmSync(fixture.directory, { recursive: true }); }
  }
});
test("tool package versions match the exact retained first-run rows and reject drift or missing packages", () => {
  const actual = "binutils 2.42-4ubuntu2.11 install ok installed\nstrace 6.8-0ubuntu2 install ok installed\nvalgrind 1:3.22.0-0ubuntu3 install ok installed\n";
  validateToolPackageVersions(actual);
  for (const changed of [actual.replace("2.42-4ubuntu2.11", "2.42-4ubuntu2.12"), actual.replace("6.8-0ubuntu2", "6.8-0ubuntu2.1"), actual.replace("1:3.22.0-0ubuntu3", "1:3.22.0-0ubuntu4"), actual.replace("install ok installed", "deinstall ok config-files"), actual.split("\n").slice(1).join("\n"), actual.trimEnd()]) assert.throws(() => validateToolPackageVersions(changed));
});
test("same-version strace reinstall precedes unchanged complete verification and retains the version comparison", () => {
  assert.deepEqual(STRACE_REINSTALL_ARGV, ["sudo", "apt-get", "install", "-y", "--no-install-recommends", "--reinstall", "strace=6.8-0ubuntu2"]);
  const source = readFileSync(new URL("./patina-directive-valgrind.ts", import.meta.url), "utf8"), before = source.indexOf('validateToolPackageVersions(String(receipt.packageVersions));'), reinstall = source.indexOf('run("strace-reinstall", [...STRACE_REINSTALL_ARGV]);'), after = source.indexOf('assert.equal(receipt.packageVersionsAfterReinstall, receipt.packageVersions,'), verification = source.indexOf('assert.equal(run("package-verification", ["dpkg", "-V", "valgrind", "strace"]).stdout, "");');
  assert(before >= 0 && before < reinstall && reinstall < after && after < verification);
});
const includeBytes = readFileSync(new URL("./fixtures/patina-header-includes-47240426068.stdout.txt", import.meta.url));
assert.equal(includeBytes.byteLength, 4975); assert.equal(sha256(includeBytes), "da50bdbd879bcc69fbe17c7dcd6baab9c6a8e0ca666b4971563b060601ee4339");
const included = new TextDecoder("utf-8", { fatal: true }).decode(includeBytes);
test("actual GCC stdout authenticates both packaged header entries even with empty -H stderr", () => {
  assert.deepEqual(validateIncludedHeaders(included), [{ path: "/usr/include/valgrind/callgrind.h", line: 1, flags: [1, 3, 4] }, { path: "/usr/include/valgrind/valgrind.h", line: 1, flags: [1, 3, 4] }]);
  assert.throws(() => validateIncludedHeaders(""));
});
test("header tokens, return-only markers, shadow paths, duplicate entries and malformed flags cannot authenticate includes", () => {
  const enter = '# 1 "/usr/include/valgrind/callgrind.h" 1 3 4';
  for (const changed of ['const char *paths = "/usr/include/valgrind/callgrind.h /usr/include/valgrind/valgrind.h";\n', included.replaceAll('" 1 3 4', '" 2 3 4'), included.replace(enter, ''), included.replaceAll('/usr/include/valgrind/callgrind.h', '/usr/local/include/valgrind/callgrind.h'), included + '# 1 "/tmp/shadow/callgrind.h" 1 3 4\n', included + enter + '\n', included.replace(enter, enter.replace('1 3 4', '1 2 3 4')), included.replace(enter, enter.replace('1 3 4', '1 1 3 4')), included.replace(enter, enter.replace('1 3 4', '1 9')), included.slice(0, -1)]) assert.throws(() => validateIncludedHeaders(changed));
});
