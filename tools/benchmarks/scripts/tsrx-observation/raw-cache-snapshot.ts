/** Physical cache custody only: no UTF-8, JSON, native schema or semantic admission. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ObservationCache } from "../pr-performance-invocation-cache.ts";

interface Location {
  root: string;
  path: string;
  original: string;
  retained: string;
  copied: boolean;
}
export type RawCacheMember =
  | (Location & { kind: "directory" })
  | (Location & { kind: "symlink"; linkTarget: Buffer | null })
  | (Location & { kind: "regular"; data: Buffer | null; verified: boolean });
export interface RawCacheFile {
  root: string;
  path: string;
  original: string;
  retained: string;
  data: Buffer;
  bytes: number;
  sha256: string;
}
export interface RawCacheFailure {
  root: string;
  path: string;
  stage: string;
  error: unknown;
}
export interface RawCacheSnapshot {
  complete: boolean;
  files: RawCacheFile[];
  members: RawCacheMember[];
  failures: RawCacheFailure[];
  reportPath: string;
}
export class RawCacheSnapshotError extends AggregateError {
  readonly snapshot: RawCacheSnapshot;
  constructor(snapshot: RawCacheSnapshot) {
    const errors = snapshot.failures.map((failure) => failure.error);
    super(
      errors,
      errors.length === 1 && errors[0] instanceof Error
        ? errors[0].message
        : "raw cache snapshot incomplete; original roots must be preserved",
    );
    this.name = "RawCacheSnapshotError";
    this.snapshot = snapshot;
  }
}
const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");
export function retainCacheSnapshot(
  cache: ObservationCache,
  destination: string,
): RawCacheSnapshot & { complete: true } {
  const distance = relative(cache.root, resolve(destination));
  assert(
    isAbsolute(distance) || distance === ".." || distance.startsWith(`..${sep}`),
    "raw snapshot must be outside its physical cache owner",
  );
  const members: RawCacheMember[] = [],
    failures: RawCacheFailure[] = [];
  const attempt = (root: string, path: string, stage: string, run: () => void) => {
    try {
      run();
    } catch (error: unknown) {
      failures.push({ root, path, stage, error });
    }
  };
  const roots = {
    VIZE_CANON_CACHE_ROOT: cache.env.VIZE_CANON_CACHE_ROOT,
    XDG_CACHE_HOME: cache.env.XDG_CACHE_HOME,
    TMPDIR: cache.env.TMPDIR,
  };
  for (const [name, root] of Object.entries(roots)) {
    let physical = false;
    attempt(name, "", "root", () => {
      assert.equal(fs.realpathSync(root), resolve(root), "physical supported root changed");
      const distance = relative(cache.root, root);
      assert(
        distance && !isAbsolute(distance) && distance !== ".." && !distance.startsWith(`..${sep}`),
        "supported root escaped original owner",
      );
      physical = true;
    });
    if (!physical) continue;
    const walk = (directory: string): void => {
      const local = relative(root, directory).split(sep).join("/");
      const member: RawCacheMember = {
        root: name,
        path: local,
        original: directory,
        retained: join(destination, name, local),
        kind: "directory",
        copied: false,
      };
      members.push(member);
      attempt(name, local, "directory", () => {
        fs.mkdirSync(member.retained, { recursive: true });
        member.copied = true;
      });
      let names: string[] = [];
      attempt(name, local, "enumerate", () => {
        names = fs.readdirSync(directory).sort();
      });
      for (const entry of names) {
        const original = join(directory, entry),
          path = relative(root, original).split(sep).join("/");
        const location = {
          root: name,
          path,
          original,
          retained: join(destination, name, path),
          copied: false,
        };
        attempt(name, path, "stat", () => {
          const info = fs.lstatSync(original);
          if (info.isSymbolicLink()) {
            const member: RawCacheMember = { ...location, kind: "symlink", linkTarget: null };
            members.push(member);
            attempt(name, path, "readlink", () => {
              member.linkTarget = fs.readlinkSync(original, { encoding: "buffer" });
            });
            if (member.linkTarget)
              attempt(name, path, "symlink", () => {
                fs.mkdirSync(dirname(member.retained), { recursive: true });
                assert(member.linkTarget);
                fs.symlinkSync(member.linkTarget, member.retained);
                assert.deepEqual(
                  fs.readlinkSync(member.retained, { encoding: "buffer" }),
                  member.linkTarget,
                );
                member.copied = true;
              });
            return; // External target bytes never enter regular-file rows.
          }
          if (info.isDirectory()) {
            walk(original);
            return;
          }
          assert(info.isFile(), "unsupported physical cache member");
          const member: RawCacheMember = {
            ...location,
            kind: "regular",
            data: null,
            verified: false,
          };
          members.push(member);
          attempt(name, path, "read", () => {
            member.data = fs.readFileSync(original);
          });
          attempt(name, path, "copy", () => {
            fs.mkdirSync(dirname(member.retained), { recursive: true });
            fs.copyFileSync(original, member.retained, fs.constants.COPYFILE_EXCL);
            member.copied = true;
            const retained = fs.readFileSync(member.retained);
            if (member.data) {
              assert.deepEqual(retained, member.data, "cache changed during raw retention");
              member.verified = true;
            }
          });
        });
      }
    };
    walk(root);
  }
  const files: RawCacheFile[] = [];
  for (const member of members)
    if (member.kind === "regular" && member.verified && member.data)
      files.push({
        root: member.root,
        path: member.path,
        original: member.original,
        retained: member.retained,
        data: member.data,
        bytes: member.data.length,
        sha256: sha(member.data),
      });
  const reportPath = join(destination, "raw-cache-snapshot.json");
  attempt("snapshot", "raw-cache-snapshot.json", "report", () => {
    fs.mkdirSync(destination, { recursive: true });
    fs.writeFileSync(
      reportPath,
      JSON.stringify(
        {
          schema: 1,
          complete: failures.length === 0,
          rawRetentionComplete: failures.length === 0,
          nativeQualified: false,
          authority:
            "physical raw bytes and membership only; no cache JSON or native schema validation",
          files: files.map(({ data: _data, ...file }) => file),
          members: members.map((member) => ({
            root: member.root,
            path: member.path,
            original: member.original,
            retained: member.retained,
            kind: member.kind,
            copied: member.copied,
            verified: member.kind === "regular" ? member.verified : null,
            linkTargetBase64:
              member.kind === "symlink" ? (member.linkTarget?.toString("base64") ?? null) : null,
            bytes: member.kind === "regular" ? (member.data?.length ?? null) : null,
            sha256: member.kind === "regular" && member.data ? sha(member.data) : null,
          })),
          failures: failures.map(({ error, ...failure }) => ({
            ...failure,
            error: error instanceof Error ? error.message : String(error),
          })),
        },
        null,
        2,
      ) + "\n",
      { flag: "wx" },
    );
  });
  const snapshot = { complete: failures.length === 0, files, members, failures, reportPath };
  if (!snapshot.complete) throw new RawCacheSnapshotError(snapshot);
  return { ...snapshot, complete: true };
}
