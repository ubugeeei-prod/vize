/** Fixed setup transport only; importing this module performs no IO or commands. */
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, fsyncSync, ftruncateSync, lstatSync, openSync, readFileSync, readSync, realpathSync, writeSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const MIRROR_PATH = "/etc/apt/apt-mirrors.txt";
export const ARCHIVE_LINE = "https://archive.ubuntu.com/ubuntu/\tpriority:2\n";
const MAX_MIRROR_BYTES = 4096;
function requireThat(value: boolean, message: string): asserts value { if (!value) throw new Error(message); }
function object(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
export function requireMirrorOwner(value: unknown): void {
  requireThat(object(value), "actual mirror identity required");
  requireThat(JSON.stringify(Object.keys(value).sort()) === JSON.stringify(["bytes", "canonical", "path", "regular", "symlink"]), "closed mirror identity required");
  requireThat(value.path === MIRROR_PATH && value.canonical === MIRROR_PATH && value.regular === true && value.symlink === false, "existing canonical regular mirror file required");
  requireThat(typeof value.bytes === "number" && Number.isSafeInteger(value.bytes) && value.bytes > 0 && value.bytes <= MAX_MIRROR_BYTES, "bounded original mirror bytes required");
}
export function selectOfficialArchive(value: unknown): string {
  requireThat(typeof value === "string" && value.isWellFormed() && value.endsWith("\n") && !value.includes("\0") && Buffer.byteLength(value) <= MAX_MIRROR_BYTES, "complete bounded UTF8 mirror list required");
  // Cloud-preferred rows are retained only as audit bytes. The selected URL is
  // the exact unconditional official row from the owning runner-image script.
  requireThat(value.split("\n").filter(line => line === ARCHIVE_LINE.slice(0, -1)).length === 1, "exact owning HTTPS archive row must already occur once");
  return ARCHIVE_LINE;
}
export function checkPackageVersions(value: unknown, phase: unknown) {
  requireThat(phase === "before" || phase === "after", "exact package-check phase required");
  requireThat(typeof value === "string" && value.length > 0 && value.endsWith("\n") && Buffer.byteLength(value) <= 4 * 1024 * 1024, "complete dpkg database query required");
  const packages: { name: string; version: string; architecture: string; status: string }[] = [];
  for (const line of value.slice(0, -1).split("\n")) {
    const columns = line.split("\t"), name = columns[0];
    const version = columns[1], architecture = columns[2], status = columns[3];
    requireThat(columns.length === 4 && typeof name === "string" && /^[a-z0-9][a-z0-9+.-]*$/u.test(name) && typeof version === "string" && /^[A-Za-z0-9.+:~_-]*$/u.test(version) && typeof architecture === "string" && /^[a-z0-9-]*$/u.test(architecture) && typeof status === "string" && ["not-installed", "config-files", "half-installed", "unpacked", "half-configured", "triggers-awaited", "triggers-pending", "installed"].includes(status), "malformed complete dpkg row");
    if (name !== "valgrind" && name !== "libc6-dbg") continue;
    const expected = name === "valgrind" ? "1:3.22.0-0ubuntu3" : "2.39-0ubuntu8.12";
    requireThat(columns.length === 4 && version === expected && architecture === "amd64" && status === "installed", "existing/installed package version, architecture or status differs; no upgrade/downgrade fallback");
    requireThat(!packages.some(row => row.name === name), "duplicate target package identity");
    packages.push({ name, version, architecture, status });
  }
  if (phase === "after") requireThat(packages.length === 2, "both exact installed package identities required");
  return { phase, packages: packages.sort((a, b) => a.name.localeCompare(b.name)) };
}
function applyMirror(): void {
  requireThat(process.getuid?.() === 0, "mirror selection requires the workflow's explicit sudo invocation");
  const initial = lstatSync(MIRROR_PATH);
  requireMirrorOwner({ path: MIRROR_PATH, canonical: realpathSync(MIRROR_PATH), regular: initial.isFile(), symlink: initial.isSymbolicLink(), bytes: initial.size });
  const fd = openSync(MIRROR_PATH, constants.O_RDWR | constants.O_NOFOLLOW);
  try {
    const opened = fstatSync(fd);
    requireThat(opened.dev === initial.dev && opened.ino === initial.ino && opened.size === initial.size, "original mirror changed while opening");
    const before = Buffer.alloc(opened.size);
    requireThat(readSync(fd, before, 0, before.length, 0) === before.length, "complete original mirror bytes required");
    const describe = (bytes: Buffer) => ({ bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), base64: bytes.toString("base64") });
    console.log(JSON.stringify({ schema: "vize.resident-apt-transport.v1", phase: "before", path: MIRROR_PATH, ...describe(before) }));
    const text = before.toString("utf8"); requireThat(Buffer.from(text).equals(before), "original mirror is not UTF8");
    const selected = Buffer.from(selectOfficialArchive(text));
    const stable = fstatSync(fd), named = lstatSync(MIRROR_PATH);
    requireThat(stable.dev === opened.dev && stable.ino === opened.ino && stable.size === opened.size && stable.mtimeMs === opened.mtimeMs && stable.ctimeMs === opened.ctimeMs && named.dev === opened.dev && named.ino === opened.ino && !named.isSymbolicLink(), "mirror owner changed before selection");
    let offset = 0;
    while (offset < selected.length) { const written = writeSync(fd, selected, offset, selected.length - offset, offset); requireThat(written > 0, "mirror write made no progress"); offset += written; }
    ftruncateSync(fd, selected.length); fsyncSync(fd);
    const after = Buffer.alloc(selected.length); requireThat(readSync(fd, after, 0, after.length, 0) === after.length && after.equals(selected), "exact selected mirror bytes required");
    const final = lstatSync(MIRROR_PATH); requireThat(final.dev === opened.dev && final.ino === opened.ino && final.size === after.length && !final.isSymbolicLink() && realpathSync(MIRROR_PATH) === MIRROR_PATH, "selected mirror owner changed");
    console.log(JSON.stringify({ schema: "vize.resident-apt-transport.v1", phase: "after", path: MIRROR_PATH, url: "https://archive.ubuntu.com/ubuntu/", ...describe(after) }));
  } finally { closeSync(fd); }
}
if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? "")).href) {
  requireThat(process.platform === "linux" && process.arch === "x64" && process.version === "v24.14.0" && process.argv.length === 3, "owning Linux x64 Node24.14.0 setup invocation required");
  const mode = process.argv[2];
  if (mode === "--select-mirror") applyMirror();
  else if (mode === "--check-packages-before" || mode === "--check-packages-after") console.log(JSON.stringify(checkPackageVersions(readFileSync(0, "utf8"), mode === "--check-packages-before" ? "before" : "after")));
  else throw new Error("only fixed mirror selection or exact package checks are admitted");
}
