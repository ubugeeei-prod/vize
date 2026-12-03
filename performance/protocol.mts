/** Prospective source contract. Parsing this file grants no runtime authorization. */
import { array, equal, fields, hash, integer, record, relativePath, requireThat, revision, string, unique } from "../tools/guards.mts";
import { BASELINE, BASELINE_TREE, CANDIDATE, CANDIDATE_TREE, PACKETS, SCHEDULE_SHA256, SEED } from "../tools/plan.mts";
import type { Manifest } from "../tools/manifest.mts";

export const A8_RUN = 47009615903;
export const A8_HEAD = "a8f8ea236958f9c89a6b8023c4805e803dc3eeb6";
export const A8_PAYLOAD = "226f86faacadfc5c071100e8293f89080cf23f21";
export const A8_TREE = "161660e3d1a8047c7449add00d739c2ed398e00b";
export const A8_MANIFEST = "af0e44139557093d981dee28de77e6817e7f889ba45e9f40595f3403fd5374fc";
export const A8_TOOLS = "37ad107a79acfcf0663b48ca877ed49d19960b7806bf7fd3730bcafcc7c6b3f5";
export const A8_AUDIT = "d9f33be00063cdf72b3cd9a69ca9c6da6172e1aabb9ee3e295b6577044319819";
export interface ImageIdentity {
  id: string; source: string; relative_path: string; bytes: number; sha256: string;
  header64_hex: string; artifact_id: number; member_path: string;
}
export interface ArtifactIdentity { id: number; name: string; bytes: number; sha256: string; run: number; workflow_head: string }
export interface ParserFile { path: string; bytes: number; sha256: string }
export interface PerformanceProtocol {
  schema: string; manifest_sha256: string; tools_sha256: string;
  images: readonly ImageIdentity[]; artifacts: readonly ArtifactIdentity[];
  parser_closure: readonly ParserFile[];
  host_scope_holds: readonly { id: string; reason: string | null }[];
  a8: { run: number; attempt: number; workflow_head: string; payload_commit: string; payload_tree: string; audit_sha256: string };
  deadlines: { controller_ms: number; command_ms: number; cleanup_grace_ms: number; workflow_ms: number };
}
export const PARSER_IMPORTS: readonly ParserFile[] = Object.freeze([
  { path: "tools/benchmarks/scripts/instruction-counts-lib.mjs", bytes: 13868, sha256: "d706aad90a1ab3c26974c7001c8a1bd006258968a858be918f352fde126ab5e3" },
  { path: "tools/benchmarks/scripts/instruction-methodology-transition.mjs", bytes: 6359, sha256: "93e870bddc19f48806c9631dd4789c0ba67f63ba5e761c9982174a2c3a85fb58" },
  { path: "tools/support/compat/davinci/toml-lite.ts", bytes: 10231, sha256: "312ebfba658b54cd2e89243c8f647891a6fc0023de19c241ceb4f205f4e11dfe" },
  { path: "tools/benchmarks/scripts/measurement-toolchain.ts", bytes: 720, sha256: "fe3006e7b23f49b5cc7313259903a44eb195538e7cea1bf2d2fc21c90827d555" },
]);
export const DEADLINES = Object.freeze({ controller_ms: 9_000_000, command_ms: 900_000, cleanup_grace_ms: 2_000, workflow_ms: 10_800_000 });
export const CAPTURE = Object.freeze({ raw_stream_bytes: 67_108_864, decode_stream_bytes: 16_777_216, single_dump_bytes: 16_777_216,
  kill_signal: "SIGKILL", launch: "detached-process-group", cleanup_scope: "observed-group-and-descendants-no-daemonization" });
export const HOST = Object.freeze({ platform: "linux", arch: "x64", node: "24.14.0", runner: "ubuntu-24.04",
  cpu: "one-actual-allowed-logical-cpu-held-for-all408", selection: "lowest-allowed-cpu-before-first-request",
  kernel_libc_cpu_affinity_tools: "actual-before-and-after-receipts", valgrind: "/usr/bin/valgrind", taskset: "/usr/bin/taskset",
  rust_or_cargo_builds: 0, tool_preparation: "before-all-measurements-no-runtime-install-or-retry" });
export const STATISTICS = Object.freeze({ estimand: "median paired batch ratio under independent stable-pair assumptions",
  BC_upper_rank: 25, BC_joint_cells: 82, BC_tail: "942649/2147483648", regression_sign_tail_max: "1/1640",
  AA_lower_rank: 6, AA_upper_rank: 26, AA_two_sided_error: "412736/2147483648", outliers: "retain-all", offsets: "none",
  AA: "hold-only-no-adjustment", uncertainty: "inconclusive-is-not-acceptance", independence: "assumption-not-established-by-AA" });
export const WINDOWS = Object.freeze({ time: "declared-request+black_box+drop+release;fullwire-from-separate-untimed-return",
  allocation: "actual-CountingAllocator<System>-start-through-return-before-wire-drop-release",
  instructions: "actual-Callgrind-start-through-return-before-wire-drop-release",
  lookup: "prepared-100000-get-batch+tuple-consumption-only;owner-construction-excluded",
  work: "untimed-authentic-replay-retains-actual-route-and-identity-witnesses" });
export const GATES = Object.freeze({ complete_response_wire: true, stable_work_within_source: true,
  all_three_counter_repeats_exact: true, candidate_allocation_calls_peak_live_no_increase_every_cell: true,
  candidate_Ir_no_increase_every_cell: true, BC_joint_upper_no_increase_every_cell: true,
  AA_excludes_one_holds_support: true, timing_acceptance_is_scope_limited: true,
  native_completion_credit: false, host_migration_credit: false, issue_closure_credit: false });

export function parsePerformanceProtocol(input: unknown, manifest: Manifest): PerformanceProtocol {
  const row = record(input);
  fields(row, ["schema", "runtime_authorization", "a8", "manifest_sha256", "tools_sha256", "sources", "prerequisite", "artifacts", "images", "parser_closure", "schedule", "deadlines", "capture", "host", "statistics", "windows", "host_scope_holds", "gates"], "prospective performance protocol");
  equal([row.schema, row.runtime_authorization, row.manifest_sha256, row.tools_sha256],
    ["vize.l3-owner-prospective-performance.v1", null, A8_MANIFEST, A8_TOOLS], "prospective-only a8 closure");
  const a8 = { run: A8_RUN, attempt: 1, workflow_head: A8_HEAD, payload_commit: A8_PAYLOAD, payload_tree: A8_TREE, audit_sha256: A8_AUDIT };
  equal(row.a8, a8, "actual source-specific prerequisite");
  equal(row.sources, { B: { commit: BASELINE, tree: BASELINE_TREE }, C: { commit: CANDIDATE, tree: CANDIDATE_TREE } }, "exact B629/C5452 sources");
  equal(row.prerequisite, { jobs: 7, actual_builds: 12, validation_responses: 328, full_wires: 82, source_work_witnesses: 164, measurement_windows: 0 }, "bounded prerequisite credit");
  equal(row.schedule, { seed: SEED, sha256: SCHEDULE_SHA256, packets: PACKETS, cells: 82, processes: 408,
    per_packet: { BC_pairs: 31, AA_pairs: 31, allocation_repeats_per_side: 3, instruction_repeats_per_side: 3 } }, "unchanged frozen408 schedule");
  equal(row.deadlines, DEADLINES, "prospective review-bound deadlines"); equal(row.capture, CAPTURE, "unchanged stream caps and cleanup scope");
  equal(row.host, HOST, "prospective host selection"); equal(row.statistics, STATISTICS, "exact statistics and assumptions");
  equal(row.windows, WINDOWS, "actual window boundaries"); equal(row.gates, GATES, "no regression and authority holds");
  equal(row.parser_closure, PARSER_IMPORTS, "complete original B629 parser import closure");
  const artifacts = array(row.artifacts).map((value): ArtifactIdentity => {
    const item = record(value); fields(item, ["id", "name", "bytes", "sha256", "run", "workflow_head"], "actual source artifact");
    const name = string(item.name); requireThat(/^l3-owner-preflight-47009615903-1-[DSQ]-[BC]$/u.test(name), "foreign prerequisite lane artifact");
    equal([item.run, item.workflow_head], [A8_RUN, A8_HEAD], "archive actual run/head");
    const bytes = integer(item.bytes, "compressed archive bytes", 1); requireThat(bytes <= 100 * 1024 * 1024, "unreviewed archive size");
    return { id: integer(item.id, "artifact id", 1), name, bytes, sha256: hash(item.sha256), run: A8_RUN, workflow_head: A8_HEAD };
  });
  requireThat(artifacts.length === 6 && artifacts.reduce((sum, item) => sum + item.bytes, 0) <= 500 * 1024 * 1024, "exact bounded six-archive inventory");
  unique(artifacts.map((item) => String(item.id)), "artifact IDs"); unique(artifacts.map((item) => item.name), "artifact lanes");
  const images = array(row.images).map((value, index): ImageIdentity => {
    const item = record(value); fields(item, ["id", "source", "relative_path", "bytes", "sha256", "header64_hex", "artifact_id", "member_path"], "authenticated normal-profile image");
    const build = manifest.builds[index]; requireThat(build !== undefined, "extra image");
    equal([item.id, item.source, item.relative_path, item.member_path], [build.id, build.expected_source, `binaries/${build.id}`, `build/binaries/${build.id}`], "full manifest-order image/source/attachment");
    const artifactId = integer(item.artifact_id, "image artifact", 1), artifact = artifacts.find((entry) => entry.id === artifactId);
    requireThat(artifact !== undefined && artifact.name.endsWith(`-${build.packet}-${build.side}`), "image foreign lane owner");
    const header = string(item.header64_hex); requireThat(/^[a-f0-9]{128}$/u.test(header), "actual 64-byte ELF header");
    requireThat(header.startsWith("7f454c46020101") && header.slice(36, 40) === "3e00", "actual ELF64 little-endian x86_64 image");
    return { id: string(item.id), source: revision(item.source), relative_path: relativePath(item.relative_path, "image path"),
      bytes: integer(item.bytes, "image bytes", 65), sha256: hash(item.sha256), header64_hex: header, artifact_id: artifactId, member_path: relativePath(item.member_path, "archive member") };
  });
  requireThat(images.length === 12 && manifest.builds.length === 12, "all12 authenticated native/instruction-feature images");
  requireThat(images.reduce((sum, image) => sum + image.bytes, 0) <= 256 * 1024 * 1024, "bounded complete image set");
  for (const artifact of artifacts) requireThat(images.filter((image) => image.artifact_id === artifact.id).length === 2, "two exact feature images per source lane");
  const holds = manifest.cells.filter((cell) => cell.acceptance === "observational-hold").map((cell) => ({ id: cell.id, reason: cell.acceptance_hold_reason }));
  requireThat(holds.length === 10 && holds.every((hold) => hold.id.startsWith("q.host.") && hold.reason !== null), "all10 actual Host holds required");
  equal(row.host_scope_holds, holds, "no Host migration/native participation waiver");
  return { schema: "vize.l3-owner-prospective-performance.v1", manifest_sha256: A8_MANIFEST, tools_sha256: A8_TOOLS,
    images, artifacts, parser_closure: PARSER_IMPORTS, host_scope_holds: holds, a8, deadlines: DEADLINES };
}
