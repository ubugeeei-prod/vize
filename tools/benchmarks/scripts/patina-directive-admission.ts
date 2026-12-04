/** Bounded admission using the unchanged normal benchmark and existing semantic tests. */
import assert from "node:assert/strict";
import { constants, copyFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { assertFreshTarget, captureProcessOutputs, retainedCommand } from "./patina-command.ts";
import type { CommandEvidence, CapturedOutput } from "./patina-command.ts";
import { directiveArtifacts } from "./patina-directive-artifacts.ts";
import { array, object, parseJson, requiredEnv, sha256, string, writeJson } from "./patina-profile-support.ts";
import type { JsonObject } from "./patina-profile-support.ts";

export const COMPACT_UNITS = [
  "promotion_preserves_all_positions_including_duplicates_and_empty_storage",
  "checked_narrow_limit_preserves_the_triggering_wide_position_once",
  "original_slice_positions_preserve_ranks_and_repeated_rule_objects_without_getter_reads",
  "invalid_internal_position_is_an_operational_error_instead_of_a_skipped_callback",
  "an_existing_internal_conversion_failure_stays_visible_after_later_pushes",
].map((name) => `markup::batch::directive_indices::tests::${name}`);
export const SEMANTIC_UNITS = [
  ...["document_phase_is_cached_after_existing_metadata_without_rereading_traversal", "non_document_metadata_never_requests_a_jsx_template_phase", "listener_requirements_append_one_getter_read_and_are_cached_for_both_traversals", "an_explicit_requirement_packet_cannot_enable_the_template_phase_for_full_traversal"].map((name) => `markup::batch::tests::${name}`),
  ...["callback_order_preserves_real_phases_configured_rank_and_nested_exit", "callback_order_retains_all_unsuppressed_complete_diagnostics", "callback_order_preserves_comment_producers_between_real_visits"].map((name) => `linter::engine::sfc::facade::tests::callback_order::${name}`),
  ...["packet_only_requirements_refuse_unqualified_l2_identically_on_direct_and_ranked_routes", "packet_only_requirements_keep_genuine_template_callbacks_on_both_routes"].map((name) => `markup::rule::tests::${name}`),
  "linter::engine::sfc::facade::tests::text_order::text_and_attribute_rules_preserve_both_registry_orders",
  ...COMPACT_UNITS,
];
export const SEMANTIC_INTEGRATION = ["deprecation_report_spans::deprecation_targets_keep_complete_native_packets_and_pinned_reference_spans", "attribute_order_spreads::whole_originals_and_controls_match_complete_service_vectors", "attribute_order_spreads::configured_error_and_disabled_rule_preserve_complete_payloads"];
const IDS = ["patina_jsx_markup_one_root", "patina_s2_markup_one_root"];
const rows = (stdout: string): JsonObject[] => stdout.split(/\r?\n/u).filter(Boolean).map((line) => object(parseJson(line)));

export function validateLayout(stdout: string, head: boolean): JsonObject {
  const row = object(parseJson(stdout));
  assert.deepEqual(Object.keys(row).sort(), ["batch", "batchAlign", "pointer", "ranked", "rankedAlign"]);
  assert.deepEqual(row, { pointer: 8, batch: head ? 912 : 904, batchAlign: 8, ranked: 48, rankedAlign: 8 });
  return row;
}
export function validateAllocations(raw: string, id: string, head: boolean): JsonObject {
  const row = object(parseJson(raw)); assert(IDS.includes(id)); assert.equal(row.bench_id, id);
  const jsx = id === IDS[0]; assert.equal(row.allocs, head ? jsx ? 0 : 7 : jsx ? 1 : 8);
  for (const key of ["alloc_bytes_peak", "rss_peak_bytes"]) { const value = row[key]; assert(typeof value === "number" && Number.isSafeInteger(value) && value >= 0); }
  assert.equal(row.fixture, jsx ? "synthetic:jsx-one-root-gallery" : "synthetic:l2-one-root-gallery"); assert(row.harness_version !== undefined); return row;
}
export function validateExactTest(stdout: string, name: string): void {
  assert.deepEqual([...stdout.matchAll(/^test ([^\n]+) \.\.\. ok$/gmu)].map((match) => match[1]), [name]);
  assert.match(stdout, /test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured;/u);
}

export async function constructorAdmission(root: string, out: string, base: string, head: string, deadlineAtMs: number, epoch: string): Promise<void> {
  const commands: CommandEvidence[] = [], builds: Record<string, unknown> = {}, allocations: Record<string, JsonObject[]> = {}, controls: string[] = [];
  const receipt: Record<string, unknown> = { source: head, base, driver: requiredEnv("GITHUB_SHA"), outcome: "running", commands, builds, allocations, controls, scope: "NORMAL constructor layout/caller-ASM artifacts + unchanged original allocation caps + 13 existing public/callback and 5 compact-index controls only. No wall/Ir/RSS/no-copy/native/whole-Clippy/merge claim.", layoutPrediction: { base: 904, head: 912, scope: "Static x64 prediction only until the actual normal rlib probe runs; layout is never performance acceptance" }, toolchain: "1.100.0 repository pin; not historical floating stable1.100.1 full allocation execution", sourceDateEpoch: epoch };
  const save = (): void => writeJson(join(out, "admission-receipt.json"), receipt, true);
  const command = (label: string, argv: readonly string[], cwd: string, env = process.env, capture?: (record: CommandEvidence) => void) => retainedCommand(out, label, argv, { cwd, env, deadlineAtMs }, (record) => { commands.push(record); save(); }, capture);
  const checked = (label: string, argv: readonly string[], cwd: string, env = process.env): string => { const child = command(label, argv, cwd, env); assert.equal(child.status, 0, `${label}: ${child.stderr.slice(-6000)}`); return child.stdout; };
  const source = join(root, "admission-source"), temp = requiredEnv("RUNNER_TEMP");
  try {
    save(); assert.equal(process.platform, "linux"); assert.equal(process.arch, "x64"); assert.equal(process.version, "v24.14.0");
    receipt.rustc = checked("admission-rustc", ["rustc", "-Vv"], root); receipt.cargo = checked("admission-cargo", ["cargo", "-V"], root);
    assert.match(String(receipt.rustc), /^rustc 1\.100\.0 /u);
    for (const key of ["RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER", "CARGO_BUILD_TARGET", "CARGO_BUILD_BUILD_DIR"]) assert.equal(process.env[key] ?? "", "");
    assertFreshTarget(source); checked("admission-clone", ["git", "clone", "--no-hardlinks", join(root, "head"), source], root);
    const normalSeals: { path: string; sha256: string }[] = [];
    for (const [role, revision] of [["base", base], ["head", head]] as const) {
      checked(`${role}-checkout`, ["git", "checkout", "--detach", revision], source);
      assert.equal(checked(`${role}-clean`, ["git", "status", "--porcelain=v1", "--untracked-files=all"], source), "");
      assert.equal(checked(`${role}-revision`, ["git", "rev-parse", "HEAD"], source).trim(), revision);
      const target = join(temp, `patina-admission-${role}`); assertFreshTarget(target);
      const env = { ...process.env, RUSTUP_TOOLCHAIN: "1.100.0", CARGO_TARGET_DIR: target, CARGO_BUILD_JOBS: "8", CARGO_INCREMENTAL: "0", SOURCE_DATE_EPOCH: epoch };
      const argv = ["cargo", "bench", "--locked", "-p", "vize_patina", "--bench", "davinci_markup", "--no-run", "--message-format=json-render-diagnostics"];
      const stdout = checked(`${role}-normal-build`, argv, source, env);
      const { artifact, evidence } = directiveArtifacts(stdout, source, readFileSync(join(source, "crates/vize_patina/Cargo.toml"), "utf8"), false);
      const binary = join(out, `${role}-normal-bench`); copyFileSync(artifact.executable, binary, constants.COPYFILE_EXCL);
      const artifacts = rows(stdout), deps = artifacts.filter((row) => row.reason === "compiler-artifact").flatMap((row) => array(row.filenames).map(string).filter((path) => /\.(?:rlib|rmeta|so)$/u.test(path)).map((path) => ({ path, sha256: sha256(readFileSync(path)), package: row.package_id, features: row.features, profile: row.profile })));
      normalSeals.push(...deps);
      const search = [...new Set(deps.map((row) => dirname(row.path)))].sort(), native = [...new Set(artifacts.filter((row) => row.reason === "build-script-executed").flatMap((row) => array(row.linked_paths).map(string)))]; assert(search.length > 0);
      const libs = array(evidence.patina.filenames).map(string).filter((path) => path.endsWith(".rlib")); assert.equal(libs.length, 1); const lib = libs[0]; assert(lib);
      const retainedLib = join(out, `${role}-normal-patina.rlib`); copyFileSync(lib, retainedLib, constants.COPYFILE_EXCL); assert.equal(sha256(readFileSync(retainedLib)), sha256(readFileSync(lib))); normalSeals.push({ path: retainedLib, sha256: sha256(readFileSync(retainedLib)) });
      const layoutSource = join(root, "tools/benchmarks/scripts/patina-directive-layout-normal.rs"), layoutBinary = join(out, `${role}-normal-layout`);
      checked(`${role}-layout-link`, ["rustc", "--edition=2024", "-C", "opt-level=3", "-C", "lto=fat", "-C", "codegen-units=1", "-C", "debug-assertions=off", "--error-format=json", "--extern", `vize_patina=${lib}`, ...search.flatMap((path) => ["-L", `dependency=${path}`]), ...native.flatMap((path) => ["-L", path]), layoutSource, "-o", layoutBinary], source, env);
      const layoutRaw = checked(`${role}-layout-run`, [layoutBinary], source, env);
      receipt[`${role}LayoutProbe`] = { raw: layoutRaw, rawSha256: sha256(layoutRaw), normalRlibSha256: sha256(readFileSync(retainedLib)), scope: "Actual normal-library Self probe retained before expected-layout assertions; no performance acceptance" }; save();
      const layout = validateLayout(layoutRaw, role === "head");
      const symbols = checked(`${role}-symbols`, ["nm", "-S", "-C", binary], source), assembly = checked(`${role}-assembly`, ["objdump", "-d", "-C", "--no-show-raw-insn", "--section=.text", binary], source);
      const functions = assembly.split(/(?=^[0-9a-f]+ <[^\n]+>:$)/mu), selected = functions.filter((body) => /MarkupRules(?:::|>::)(?:new|populate)|davinci_markup::davinci_markup|davinci_markup::davinci_l2_markup/u.test(body));
      assert(selected.some((body) => /davinci_markup::davinci_markup/u.test(body))); assert(selected.some((body) => /davinci_markup::davinci_l2_markup/u.test(body)));
      writeJson(join(out, `${role}-selected-assembly.json`), { source: revision, fullSha256: sha256(assembly), selected }, true);
      builds[role] = { revision, argv, artifact, evidence, binary, binarySha256: sha256(readFileSync(binary)), retainedLib, retainedLibSha256: sha256(readFileSync(retainedLib)), dependencies: deps, search, native, layout, layoutSourceSha256: sha256(readFileSync(layoutSource)), layoutBinarySha256: sha256(readFileSync(layoutBinary)), symbolsSha256: sha256(symbols), assemblySha256: sha256(assembly), noCopyVerdict: "UNREVIEWED: actual caller/populate/full-copy/stack analysis required; inline is not proof" }; save();
      const criterion = join(source, "criterion-admission"), reportDir = join(source, "tools/benchmarks/results/davinci"); assert(!existsSync(criterion));
      for (const id of IDS) assert(!existsSync(join(reportDir, id + ".json")), "stale report before admission process");
      let outputs: CapturedOutput[] = [];
      const measured = command(`${role}-allocations`, [binary, "--bench", "--quick"], source, { ...env, CRITERION_HOME: criterion }, (record) => { outputs = captureProcessOutputs(out, `${role}-allocations`, [...IDS.map((id) => ({ source: join(reportDir, id + ".json"), name: id + ".json" })), { source: criterion, name: "criterion" }]); receipt[`${role}Capture`] = { status: record.status, outputs, wallAcceptance: "NONE: quick raw data retained but unqualified" }; save(); });
      assert.equal(measured.status, 0);
      allocations[role] = IDS.map((id) => { const captured = outputs.find((row) => row.source === join(reportDir, id + ".json")); assert(captured?.available && captured.kind === "file"); return validateAllocations(readFileSync(captured.retained, "utf8"), id, role === "head"); });
      const rawCriterion = outputs.find((row) => row.source === criterion); assert(rawCriterion?.available && rawCriterion.kind === "directory");
      for (const id of IDS) rmSync(join(reportDir, id + ".json")); rmSync(criterion, { recursive: true });
      for (const dependency of deps) assert.equal(sha256(readFileSync(dependency.path)), dependency.sha256);
      assert.equal(checked(`${role}-clean-after`, ["git", "status", "--porcelain=v1", "--untracked-files=all"], source), ""); save();
    }
    for (const [index, id] of IDS.entries()) { const a = allocations.base?.[index], b = allocations.head?.[index]; assert(a && b); assert.equal(a.bench_id, id); assert.deepEqual(a.fixture, b.fixture); assert.deepEqual(a.harness_version, b.harness_version); }
    const target = join(temp, "patina-admission-controls"); assertFreshTarget(target);
    const env = { ...process.env, RUSTUP_TOOLCHAIN: "1.100.0", CARGO_TARGET_DIR: target, CARGO_BUILD_JOBS: "8", CARGO_INCREMENTAL: "0", SOURCE_DATE_EPOCH: epoch };
    const testArgv = ["cargo", "test", "--locked", "--profile", "ci-opt", "-p", "vize_patina", "--lib", "--test", "integration", "--no-run", "--message-format=json-render-diagnostics"];
    const compiled = rows(checked("admission-controls-build", testArgv, source, env)).filter((row) => row.reason === "compiler-artifact" && row.executable !== null && string(row.package_id).startsWith("path+" + pathToFileURL(join(source, "crates/vize_patina")).href + "#"));
    assert.equal(compiled.length, 2);
    for (const [kind, names] of [["vize_patina", SEMANTIC_UNITS], ["integration", SEMANTIC_INTEGRATION]] as const) {
      const matches = compiled.filter((row) => object(row.target).name === kind); assert.equal(matches.length, 1); const row = matches[0]; assert(row); assert.deepEqual(row.features, []); assert.equal(object(row.profile).test, true); assert.equal(object(row.profile).opt_level, "3"); assert.equal(object(row.profile).debug_assertions, false); assert.equal(object(row.profile).overflow_checks, false);
      assert.equal(object(row.target).src_path, join(source, kind === "vize_patina" ? "crates/vize_patina/src/lib.rs" : "crates/vize_patina/tests/main.rs"));
      assert.deepEqual(object(row.target).kind, kind === "vize_patina" ? ["lib"] : ["test"]);
      const binary = string(row.executable), list = checked(`${kind}-controls-list`, [binary, "--list"], source, env); receipt[`${kind}Controls`] = { artifact: row, executableSha256: sha256(readFileSync(binary)) }; save();
      for (const [index, name] of names.entries()) { assert(list.split("\n").includes(name + ": test"), name); validateExactTest(checked(`${kind}-control-${index}`, [binary, "--exact", name, "--show-output", "--test-threads=1"], source, env), name); controls.push(name); save(); }
    }
    assert.equal(controls.length, 18); assert.equal(new Set(controls).size, 18);
    for (const dependency of normalSeals) assert.equal(sha256(readFileSync(dependency.path)), dependency.sha256);
    receipt.outcome = "admission-artifacts-complete";
  } catch (error: unknown) { receipt.outcome = "failed"; receipt.failure = error instanceof Error ? { message: error.message, stack: error.stack ?? null } : String(error); throw error; }
  finally { save(); }
}
