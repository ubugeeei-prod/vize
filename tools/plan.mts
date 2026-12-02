/** Frozen before results: 31 adjacent B/C and 31 same-B A/A pairs per packet. */
import { createHash } from "node:crypto";
import { canonical, equal, requireThat, sha256 } from "./guards.mts";

export const BASELINE = "629c8e3d20d6f05a47d3c4cb882a39546f8ba95f";
export const CANDIDATE = "5452bc76eb980a1c5ac56c2b1bd1979f071b3a1e";
export const BASELINE_TREE = "07618fc07ad707e8e5c8e0ed99affc337f124861";
export const CANDIDATE_TREE = "edc1530bc8cbaff54d98896c76e961eb98984725";
export const PATCH_SHA256 = "135f28ec2333ff0ac403a5853361cbadb542ef2d68f4b51d0f4fd70962a81b08";
export const SEED = "a5ea3a18329128197a34b0193afde872a8d94f44ae1da497a5ce6a31fb0cb48a";
export const SCHEDULE_SHA256 = "b443aa78cca5e96013005ebe2ec98d544cf9940821e60fcee26a360b99754967";
export const PROBE = "/tmp/l3-owner-perf/probe";
export const GUEST_CWD = "/tmp/l3-owner-perf";
export const TARGET = "x86_64-unknown-linux-gnu";
export const TOOLCHAIN = "1.100.0";
export const ALLOCATOR = "CountingAllocator<System>";
export const MAX_SINGLE_DUMP_BYTES = 16 * 1024 * 1024;
export const LIBC_DISPATCH = "glibc.cpu.hwcaps=-AVX,-AVX2,-AVX512F,-AVX512VL,-AVX512BW,-AVX_Fast_Unaligned_Load,-ERMS,-FSRM,-Prefer_ERMS,-Prefer_FSRM,-SSSE3,-SSE4_1,-SSE4_2";
export type Packet = "D" | "S" | "Q";
export type Side = "B" | "C";
export type Label = Side | "A1" | "A2";
export type Mode = "time" | "observe" | "instruction";
export interface Block { readonly block: number; readonly execution_ordinal: number; readonly process_order: readonly Label[] }
function sortedIndices(salt: string): number[] {
  const score = (index: number): string => {
    const bytes = Buffer.alloc(4); bytes.writeUInt32BE(index);
    return createHash("sha256").update(Buffer.from(SEED, "hex")).update("\0").update(salt).update("\0").update(bytes).digest("hex");
  };
  return Array.from({ length: 31 }, (_, index) => index).sort((left, right) => {
    const a = score(left), b = score(right); return a < b ? -1 : a > b ? 1 : left - right;
  });
}
function frozenSchedule(): readonly Block[] {
  const first = (salt: string) => new Set(sortedIndices(salt).slice(0, 16));
  const bc = first("bc-lane-order"), aa = first("aa-lane-order"), group = first("pair-group-order");
  const blocks = sortedIndices("block-order").map((block, execution_ordinal) => {
    const pair: Label[] = bc.has(block) ? ["B", "C"] : ["C", "B"];
    const control: Label[] = aa.has(block) ? ["A1", "A2"] : ["A2", "A1"];
    return Object.freeze({ block, execution_ordinal, process_order: Object.freeze(group.has(block) ? [...pair, ...control] : [...control, ...pair]) });
  });
  requireThat(sha256(canonical(blocks)) === SCHEDULE_SHA256, "frozen schedule SHA256 mismatch");
  return Object.freeze(blocks);
}
export const SCHEDULE = frozenSchedule();
export const PACKETS: readonly Packet[] = Object.freeze(["D", "S", "Q"]);
export interface Invocation { readonly packet: Packet; readonly mode: Mode; readonly label: Label; readonly run: number; readonly ordinal: number }
export const INVOCATIONS: readonly Invocation[] = Object.freeze(PACKETS.flatMap((packet) => {
  const time = SCHEDULE.flatMap((block) => block.process_order.map((label, offset) => Object.freeze({ packet, mode: "time", label, run: block.block, ordinal: block.execution_ordinal * 4 + offset })));
  const repeated = (mode: "observe" | "instruction") => [0, 1, 2].flatMap((run) => {
    const labels: Side[] = run === 1 ? ["C", "B"] : ["B", "C"];
    return labels.map((label, offset) => Object.freeze({ packet, mode, label, run, ordinal: 124 + (mode === "instruction" ? 6 : 0) + run * 2 + offset }));
  });
  return [...time, ...repeated("observe"), ...repeated("instruction")];
}));
requireThat(INVOCATIONS.length === 408, "exactly 408 process receipts required");
export function side(label: Label): Side { return label === "C" ? "C" : "B"; }
export function guestEnvironment(mode: Mode): Record<string, string> {
  return mode === "instruction" ? { PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C", VIZE_INSTRUCTION_COUNTS: "1", GLIBC_TUNABLES: LIBC_DISPATCH } : { PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C" };
}
// Per-cell repetitions are frozen in Rust/the case manifest; there is no CLI override.
export function guestArgv(packet: Packet, mode: Mode): readonly string[] {
  const probe = [PROBE, packet, mode];
  return mode === "instruction" ? ["/usr/bin/valgrind", "--tool=callgrind", "--instr-atstart=no", "--cache-sim=no", "--branch-sim=no", "--callgrind-out-file=/tmp/l3-owner-perf/active.callgrind", "--error-exitcode=97", ...probe] : probe;
}
export function validateSchedule(value: unknown): void { equal(value, SCHEDULE, "frozen schedule"); }
