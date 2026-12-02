/** Retain physical member bytes/membership before validating native cache schemas. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ObservationCache } from "./pr-performance-invocation-cache.ts";
import { fatalUtf8, jsonValue, object, strings } from "./tsrx-cli-schema.ts";

interface Member {
  root: string;
  path: string;
  kind: "directory" | "regular" | "symlink";
  bytes?: Buffer;
  copied: boolean;
}
export function nativeCache(cache: ObservationCache, destination?: string) {
  const entries: Member[] = [];
  let validationComplete = false;
  const failures: { root: string; path: string; stage: string; error: unknown }[] = [];
  const files: {
    root: string;
    path: string;
    bytes: number;
    sha256: string;
    key: string | null;
    native: boolean;
  }[] = [];
  const roots = {
    VIZE_CANON_CACHE_ROOT: cache.env.VIZE_CANON_CACHE_ROOT,
    XDG_CACHE_HOME: cache.env.XDG_CACHE_HOME,
    TMPDIR: cache.env.TMPDIR,
  };
  if (destination) {
    const distance = relative(cache.root, resolve(destination));
    assert(
      isAbsolute(distance) || distance === ".." || distance.startsWith(`..${sep}`),
      "raw snapshot must be outside its physical cache owner",
    );
  }
  const attempt = (root: string, path: string, stage: string, run: () => void) => {
    try {
      run();
    } catch (error: unknown) {
      failures.push({ root, path, stage, error });
    }
  };
  // Phase one never decodes data. Every sibling/root is attempted even after a
  // failed read, copy, stat or directory enumeration. Auxiliary files are raw
  // evidence too, but do not enter the existing native JSON admission schema.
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
      const member: Member = { root: name, path: local, kind: "directory", copied: false };
      entries.push(member);
      if (destination)
        attempt(name, local, "directory", () => {
          fs.mkdirSync(join(destination, name, local), { recursive: true });
          member.copied = true;
        });
      let names: string[] = [];
      attempt(name, relative(root, directory), "enumerate", () => {
        names = fs.readdirSync(directory).sort();
      });
      for (const entry of names) {
        const source = join(directory, entry),
          local = relative(root, source).split(sep).join("/");
        attempt(name, local, "stat", () => {
          const info = fs.lstatSync(source);
          if (info.isSymbolicLink()) {
            const member: Member = { root: name, path: local, kind: "symlink", copied: false };
            entries.push(member);
            attempt(name, local, "readlink", () => {
              member.bytes = fs.readlinkSync(source, { encoding: "buffer" });
            });
            if (destination && member.bytes)
              attempt(name, local, "symlink", () => {
                const target = join(destination, name, local);
                fs.mkdirSync(dirname(target), { recursive: true });
                fs.symlinkSync(member.bytes!, target);
                assert.deepEqual(fs.readlinkSync(target, { encoding: "buffer" }), member.bytes);
                member.copied = true;
              });
            return; // Membership is retained; external target bytes are never followed.
          }
          if (info.isDirectory()) {
            walk(source);
            return;
          }
          if (!info.isFile()) throw new Error("unsupported physical cache member");
          const member: Member = { root: name, path: local, kind: "regular", copied: false };
          entries.push(member);
          attempt(name, local, "read", () => {
            member.bytes = fs.readFileSync(source);
          });
          if (destination)
            attempt(name, local, "copy", () => {
              const target = join(destination, name, local);
              fs.mkdirSync(dirname(target), { recursive: true });
              fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
              member.copied = true;
              const retained = fs.readFileSync(target);
              if (member.bytes)
                assert.deepEqual(retained, member.bytes, "cache changed during raw retention");
            });
        });
      }
    };
    walk(root);
  }
  const report = () => {
    if (!destination) return;
    attempt("snapshot", "native-cache-retention.json", "report", () => {
      fs.mkdirSync(destination, { recursive: true });
      fs.writeFileSync(
        join(destination, "native-cache-retention.json"),
        JSON.stringify(
          {
            complete: validationComplete && failures.length === 0,
            validationComplete,
            rawRetentionComplete: failures.every((failure) => failure.stage === "validate"),
            members: entries.map((entry) => ({
              root: entry.root,
              path: entry.path,
              kind: entry.kind,
              linkTargetBase64:
                entry.kind === "symlink" ? (entry.bytes?.toString("base64") ?? null) : null,
              copied: entry.copied,
              bytes: entry.bytes?.length ?? null,
              sha256: entry.bytes ? createHash("sha256").update(entry.bytes).digest("hex") : null,
            })),
            failures: failures.map(({ error, ...failure }) => ({
              ...failure,
              error: error instanceof Error ? error.message : String(error),
            })),
          },
          null,
          2,
        ) + "\n",
      );
    });
  };
  report(); // Raw custody survives even the first UTF-8/JSON/schema failure.
  for (const { root, path, bytes, kind } of entries) {
    if (kind !== "regular" || !bytes || !path.endsWith(".tsbuildinfo")) continue;
    attempt(root, path, "validate", () => {
      const value: unknown = JSON.parse(fatalUtf8(bytes));
      object(value, "actual native cache must be JSON");
      let key: string | null = null;
      const native = !path.endsWith(".receipt.tsbuildinfo");
      if (!native) {
        assert(
          typeof value.key === "string" && value.key.length > 0,
          "native receipt key required",
        );
        key = value.key;
      } else {
        assert.equal(value.version, "7.0.2", "pinned Corsa buildinfo required");
        strings(value.fileNames, "native fileNames required");
        assert(value.fileNames.length > 0 && Array.isArray(value.fileInfos));
        assert.equal(value.fileInfos.length, value.fileNames.length);
        assert(
          Array.isArray(value.semanticDiagnosticsPerFile) &&
            value.semanticDiagnosticsPerFile.length > 0,
        );
        object(value.options, "native compiler options required");
        assert(jsonValue(value), "complete finite native buildinfo required");
      }
      files.push({
        root,
        path,
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        key,
        native,
      });
    });
  }
  validationComplete = true;
  report();
  if (failures.length === 1) throw failures[0]!.error;
  if (failures.length > 1)
    throw new AggregateError(
      failures.map((failure) => failure.error),
      "native cache retention/admission incomplete; original roots must be preserved",
    );
  return files;
}

export function requireNativeCache(files: ReturnType<typeof nativeCache>): void {
  const receipts = files.filter((file) => file.key !== null),
    native = files.filter((file) => file.native);
  assert(receipts.length > 0, "actual nonempty native receipt required");
  assert(native.length > 0, "actual Corsa buildinfo required");
  for (const receipt of receipts) {
    const infoPath = receipt.path.replace(/\.receipt\.tsbuildinfo$/u, ".tsbuildinfo");
    assert(
      native.some((file) => file.root === receipt.root && file.path === infoPath),
      "each receipt must own actual buildinfo",
    );
  }
}
