/** Authenticate the actual packaged client headers and execution chain before Rust. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { retainedCommand } from "./patina-command.ts";
import type { CommandEvidence } from "./patina-command.ts";
import { array, object, parseJson, requiredEnv, sha256, string, writeJson } from "./patina-profile-support.ts";

const FILES = ["/usr/include/valgrind/valgrind.h", "/usr/include/valgrind/callgrind.h", "/usr/bin/valgrind", "/usr/bin/valgrind.bin", "/usr/libexec/valgrind/callgrind-amd64-linux", "/usr/bin/strace"];
export const STRACE_REINSTALL_ARGV = ["sudo", "apt-get", "install", "-y", "--no-install-recommends", "--reinstall", "strace=6.8-0ubuntu2"] as const;
export function validateToolPackageVersions(stdout: string): void {
  assert.equal(stdout, "binutils 2.42-4ubuntu2.11 install ok installed\nstrace 6.8-0ubuntu2 install ok installed\nvalgrind 1:3.22.0-0ubuntu3 install ok installed\n", "tool package drift from the retained first-run versions refuses qualification");
}
function gnuplotSnapshot(): { path: string; realpath: string; sha256: string } | null {
  const path = "/usr/bin/gnuplot";
  return existsSync(path) ? { path, realpath: realpathSync(path), sha256: sha256(readFileSync(path)) } : null;
}
export function verifyValgrindTools(root: string): void {
  const receipt = object(parseJson(readFileSync(join(root, "patina-directive-performance/tools/receipt.json"), "utf8")));
  assert.equal(receipt.outcome, "authenticated"); assert.equal(receipt.straceExit97, 97);
  assert.deepEqual(array(receipt.files).map((raw) => string(object(raw).path)), FILES);
  for (const raw of array(receipt.files)) { const row = object(raw), path = string(row.path); assert.equal(realpathSync(path), row.realpath); assert.equal(sha256(readFileSync(path)), row.sha256); }
  assert(!existsSync("/usr/local/include/valgrind"), "unowned local Valgrind headers shadow packaged files");
  assert.deepEqual(Object.keys(process.env).filter((key) => /^(VALGRIND_REQUESTS|GUNGRAUN|IAI_CALLGRIND).*VALGRIND_INCLUDE$/u.test(key)), [], "Valgrind include overrides escape authenticated headers");
  for (const key of ["CPATH", "C_INCLUDE_PATH", "CPLUS_INCLUDE_PATH", "CPPFLAGS", "CFLAGS"]) assert(!(key in process.env), "header probe override, including an empty value: " + key);
  assert.deepEqual(Object.keys(process.env).filter((key) => key.startsWith("BINDGEN_EXTRA_CLANG_ARGS")), [], "bindgen header overrides are unauthenticated");
}
export function authenticateValgrindTools(root: string): void {
  assert.equal(process.platform, "linux"); assert.equal(process.arch, "x64");
  const out = join(root, "patina-directive-performance/tools"); mkdirSync(out, { recursive: true });
  const start = Number(requiredEnv("VIZE_QUALIFICATION_STARTED_SECONDS")); assert(Number.isSafeInteger(start) && start > 0);
  const deadlineAtMs = start * 1000 + 64 * 60 * 1000;
  const commands: CommandEvidence[] = [], receipt: Record<string, unknown> = { outcome: "started", commands };
  const save = (): void => writeJson(join(out, "receipt.json"), receipt, true);
  const run = (label: string, argv: string[], status = 0) => { const result = retainedCommand(out, label, argv, { cwd: root, env: process.env, deadlineAtMs }, (row) => { commands.push(row); save(); }); assert.equal(result.status, status, result.stderr); return result; };
  try {
    run("apt-update", ["sudo", "apt-get", "update"]);
    run("apt-tools", ["sudo", "apt-get", "install", "-y", "--no-install-recommends", "valgrind", "strace", "binutils"]);
    receipt.initialGnuplot = { fixedGuestPath: gnuplotSnapshot(), normalPath: process.env.PATH ?? null, scope: "Availability recorded before every normal compile/sample; no GNUplot installation until all normal outputs are retained" };
    receipt.packageVersions = run("package-versions", ["dpkg-query", "-W", "-f=${Package} ${Version} ${Status}\n", "valgrind", "strace", "binutils"]).stdout;
    validateToolPackageVersions(String(receipt.packageVersions));
    run("strace-reinstall", [...STRACE_REINSTALL_ARGV]);
    receipt.packageVersionsAfterReinstall = run("package-versions-after-reinstall", ["dpkg-query", "-W", "-f=${Package} ${Version} ${Status}\n", "valgrind", "strace", "binutils"]).stdout;
    assert.equal(receipt.packageVersionsAfterReinstall, receipt.packageVersions, "reinstall must preserve every authenticated tool package version");
    assert.equal(run("package-verification", ["dpkg", "-V", "valgrind", "strace"]).stdout, "");
    receipt.packageOwnership = run("package-ownership", ["dpkg-query", "-S", ...FILES]).stdout;
    for (const path of FILES) assert(String(receipt.packageOwnership).includes(": " + path));
    assert(!existsSync("/usr/local/include/valgrind"));
    assert.deepEqual(Object.keys(process.env).filter((key) => /^(VALGRIND_REQUESTS|GUNGRAUN|IAI_CALLGRIND).*VALGRIND_INCLUDE$/u.test(key)), []);
    receipt.valgrind = run("valgrind-version", ["/usr/bin/valgrind", "--version"]).stdout.trim();
    receipt.strace = run("strace-version", ["/usr/bin/strace", "--version"]).stdout;
    receipt.objdump = run("objdump-version", ["objdump", "--version"]).stdout;
    const macros = run("header-macros", ["cc", "-dM", "-E", "-x", "c", "-include", "valgrind/callgrind.h", "/dev/null"]).stdout;
    for (const name of ["CALLGRIND_START_INSTRUMENTATION", "CALLGRIND_STOP_INSTRUMENTATION", "CALLGRIND_DUMP_STATS_AT", "VALGRIND_DO_CLIENT_REQUEST_EXPR"]) assert.match(macros, new RegExp("^#define " + name + "(?:\\(|\\s)", "mu"));
    assert.doesNotMatch(macros, /^#define NVALGRIND(?:\s|$)/mu);
    const version = /^valgrind-(\d+)\.(\d+)\./u.exec(String(receipt.valgrind)); assert(version);
    assert.match(macros, new RegExp("^#define __VALGRIND_MAJOR__ " + version[1] + "$", "mu"));
    assert.match(macros, new RegExp("^#define __VALGRIND_MINOR__ " + version[2] + "$", "mu"));
    receipt.includeTrace = run("header-includes", ["cc", "-H", "-E", "-x", "c", "-include", "valgrind/callgrind.h", "/dev/null"]).stderr;
    assert(String(receipt.includeTrace).includes("/usr/include/valgrind/callgrind.h"));
    const propagation = run("strace-status97", ["/usr/bin/strace", "/bin/sh", "-c", "exit 97"], 97);
    receipt.straceExit97 = propagation.status;
    receipt.files = FILES.map((path) => ({ path, realpath: realpathSync(path), sha256: sha256(readFileSync(path)) }));
    receipt.outcome = "authenticated"; save(); verifyValgrindTools(root);
  } catch (error: unknown) { receipt.outcome = "failed"; receipt.failure = String(error); throw error; }
  finally { save(); }
}
/** This installation is called only after every untraced normal sample is retained. */
export function prepareInstructionGnuplot(root: string, deadlineAtMs: number): void {
  const out = join(root, "patina-directive-performance/tools");
  const commands: CommandEvidence[] = [], receipt: Record<string, unknown> = { outcome: "started", commands, scope: "New explicit instruction-only tool input after all normal measurements; no old failed-dump recovery" };
  const save = (): void => writeJson(join(out, "gnuplot-receipt.json"), receipt, true);
  const run = (label: string, argv: string[]): string => { const result = retainedCommand(out, "gnuplot-" + label, argv, { cwd: root, env: process.env, deadlineAtMs }, (row) => { commands.push(row); save(); }); assert.equal(result.status, 0, result.stderr); return result.stdout; };
  try {
    const before = object(parseJson(readFileSync(join(out, "receipt.json"), "utf8")));
    assert.deepEqual(gnuplotSnapshot(), object(before.initialGnuplot).fixedGuestPath, "GNUplot availability changed during normal measurement");
    receipt.normalAvailability = before.initialGnuplot;
    run("install", ["sudo", "apt-get", "install", "-y", "--no-install-recommends", "gnuplot-nox"]);
    receipt.package = run("package", ["dpkg-query", "-W", "-f=${Package} ${Version} ${Status}\n", "gnuplot-nox"]);
    assert.equal(run("verify", ["dpkg", "-V", "gnuplot-nox"]), "");
    const executable = "/usr/bin/gnuplot", real = realpathSync(executable);
    receipt.owner = run("owner", ["dpkg-query", "-S", real]); assert(String(receipt.owner).startsWith("gnuplot-nox: "));
    receipt.version = run("version", [executable, "--version"]); assert.match(String(receipt.version), /^gnuplot [0-9]/u);
    receipt.executable = { path: executable, realpath: real, sha256: sha256(readFileSync(executable)) };
    verifyValgrindTools(root); receipt.outcome = "authenticated-instruction-only";
  } catch (error: unknown) { receipt.outcome = "failed"; receipt.failure = String(error); throw error; }
  finally { save(); }
}
export function verifyInstructionGnuplot(root: string): void {
  const receipt = object(parseJson(readFileSync(join(root, "patina-directive-performance/tools/gnuplot-receipt.json"), "utf8")));
  assert.equal(receipt.outcome, "authenticated-instruction-only"); assert.deepEqual(gnuplotSnapshot(), receipt.executable);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) authenticateValgrindTools(requiredEnv("GITHUB_WORKSPACE"));
