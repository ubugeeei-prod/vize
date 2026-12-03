/** Physical supported-root observation only; no cache/native/performance admission. */
import fs, { constants, type BigIntStats, type PathLike } from "node:fs";
import path from "node:path";
import { RetentionStore, type BlobReference } from "../cache-campaign-retention.ts";
import type { ObservationCache } from "../../tools/benchmarks/scripts/pr-performance-invocation-cache.ts";

type Phase = "before" | "after";
type Metadata = Record<"dev" | "ino" | "mode" | "nlink" | "size" | "mtimeNs" | "ctimeNs", string>;
export interface JsxCacheEntry {
  /** Original byte names; these segments are never decoded to construct filesystem paths. */
  segmentsBase64: string[];
  kind: "directory" | "file" | "link" | "special" | "unreadable";
  before?: Metadata;
  after?: Metadata;
  openedBefore?: Metadata;
  openedAfter?: Metadata;
  namesBeforeBase64?: string[];
  namesAfterBase64?: string[];
  data?: BlobReference;
}
export interface JsxCacheManifest {
  schema: "vize.jsx-supported-root-observation";
  version: 1;
  origin: "observer-filesystem-snapshot-not-native-cache-receipt";
  phase: Phase;
  root: string;
  cwdPhysical: string;
  env: ObservationCache["env"];
  pathEncoding: "base64-byte-segments";
  entries: JsxCacheEntry[];
  invalid: string[];
  scope: string;
}
export interface RetainedJsxCacheObservation {
  witness: JsxCacheManifest;
  manifest: BlobReference | null;
  /** Final write failures occur after the filesystem witness Buffer was encoded. */
  manifestRetentionErrors: string[];
}
export class InvalidJsxCacheWitness extends Error {
  readonly observation: RetainedJsxCacheObservation;
  constructor(observation: RetainedJsxCacheObservation) {
    super("invalid supported-root observation; preserve the original physical root");
    this.name = "InvalidJsxCacheWitness";
    this.observation = observation;
  }
}

const metadataKeys = ["dev", "ino", "mode", "nlink", "size", "mtimeNs", "ctimeNs"] as const;
function metadata(info: BigIntStats): Metadata {
  return Object.fromEntries(metadataKeys.map((key) => [key, info[key].toString()])) as Metadata;
}
function equal(a: Metadata, b: Metadata): boolean {
  return metadataKeys.every((key) => a[key] === b[key]);
}
function outside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
}
function names(directory: PathLike): Buffer[] {
  return fs.readdirSync(directory, { encoding: "buffer" }).sort(Buffer.compare);
}
function encoded(values: readonly Buffer[]): string[] {
  return values.map((value) => value.toString("base64"));
}
function sameNames(a: readonly Buffer[], b: readonly Buffer[]): boolean {
  return a.length === b.length && a.every((value, index) => value.equals(b[index]!));
}
function child(parent: Buffer, name: Buffer): Buffer {
  return Buffer.concat([parent, Buffer.from(path.sep), name]);
}

/**
 * Future caller must bind actual pre-launch quiescence / owned-group closure.
 * This API cannot establish that precondition or atomic filesystem isolation.
 * Invalidity throws AFTER attempted retention, so the existing lifecycle keeps
 * the original root. Never catch it and return success from a lifecycle callback.
 */
export function observeJsxCacheRoot(
  cache: ObservationCache,
  store: RetentionStore,
  phase: Phase,
): RetainedJsxCacheObservation {
  const witness: JsxCacheManifest = {
    schema: "vize.jsx-supported-root-observation",
    version: 1,
    origin: "observer-filesystem-snapshot-not-native-cache-receipt",
    phase,
    root: cache.root,
    cwdPhysical: cache.cwdPhysical,
    env: { ...cache.env },
    pathEncoding: "base64-byte-segments",
    entries: [],
    invalid: [],
    scope:
      "current declared physical supported roots only; no transitive no-I/O, statelessness, native-origin, call-count, loader, group-closure or performance proof",
  };
  const invalid = (entry: JsxCacheEntry | null, reason: string) => {
    witness.invalid.push(`${entry ? JSON.stringify(entry.segmentsBase64) : "root"}: ${reason}`);
  };
  let safeStore = false;
  try {
    let rootPhysical = cache.root;
    try {
      rootPhysical = fs.realpathSync(cache.root);
    } catch {
      /* Missing root is recorded below, never inferred empty. */
    }
    const info = fs.lstatSync(store.output);
    safeStore =
      info.isDirectory() &&
      !info.isSymbolicLink() &&
      fs.realpathSync(store.output) === store.output &&
      outside(rootPhysical, store.output) &&
      outside(rootPhysical, path.join(store.output, "retained")) &&
      outside(path.join(store.output, "retained"), rootPhysical);
    for (const suffix of [
      "retained",
      "retained/blobs",
      "retained/blobs/sha256",
      "retained/refusals",
    ]) {
      const candidate = path.join(store.output, suffix),
        existing = fs.lstatSync(candidate, { throwIfNoEntry: false });
      if (
        existing &&
        (!existing.isDirectory() ||
          existing.isSymbolicLink() ||
          fs.realpathSync(candidate) !== candidate)
      )
        safeStore = false;
    }
  } catch (error) {
    invalid(null, `retention owner unavailable: ${String(error)}`);
  }
  if (!safeStore) {
    invalid(
      null,
      "retention owner must be an existing physical directory outside the observed root",
    );
    throw new InvalidJsxCacheWitness({ witness, manifest: null, manifestRetentionErrors: [] });
  }
  const retain = (entry: JsxCacheEntry, data: Buffer) => {
    // This exact actual read Buffer supplies the stored bytes and hash. Unknown
    // extensions, 0B files and link text are not filtered or replaced by receipts.
    entry.data = store.put(data);
    if (entry.data.retentionError) invalid(entry, entry.data.retentionError);
  };
  if (phase !== "before" && phase !== "after") invalid(null, "unknown observation phase");
  try {
    if (!fs.lstatSync(cache.root).isDirectory()) invalid(null, "owned root is not a directory");
    if (!path.isAbsolute(cache.root) || fs.realpathSync(cache.root) !== cache.root)
      invalid(null, "root is not the existing physical absolute owner");
    if (
      fs.realpathSync(cache.cwdPhysical) !== cache.cwdPhysical ||
      !outside(cache.cwdPhysical, cache.root)
    )
      invalid(null, "root must be physically outside the invocation cwd");
  } catch (error) {
    invalid(null, `root/cwd identity unavailable: ${String(error)}`);
  }
  const expected = {
    VIZE_CANON_CACHE_ROOT: path.join(cache.root, "canon"),
    XDG_CACHE_HOME: path.join(cache.root, "xdg"),
    TMPDIR: path.join(cache.root, "tmp"),
    TMP: path.join(cache.root, "tmp"),
    TEMP: path.join(cache.root, "tmp"),
  };
  if (
    JSON.stringify(Object.keys(cache.env).sort()) !==
      JSON.stringify(Object.keys(expected).sort()) ||
    Object.entries(expected).some(
      ([key, value]) => cache.env[key as keyof typeof cache.env] !== value,
    )
  )
    invalid(null, "supported environment keys/subroots differ from the actual lifecycle layout");
  for (const directory of new Set(Object.values(expected))) {
    try {
      const info = fs.lstatSync(directory);
      if (!info.isDirectory() || info.isSymbolicLink() || fs.realpathSync(directory) !== directory)
        invalid(null, `supported subroot is not an existing physical directory: ${directory}`);
    } catch (error) {
      invalid(null, `supported subroot unavailable: ${String(error)}`);
    }
  }
  type Frame = {
    file: Buffer;
    segments: Buffer[];
    post?: { entry: JsxCacheEntry; before: Metadata; names: Buffer[] };
  };
  const stack: Frame[] = [{ file: Buffer.from(cache.root), segments: [] }];
  while (stack.length > 0) {
    const frame = stack.pop()!;
    if (frame.post) {
      const { entry, before, names: initial } = frame.post;
      try {
        const finalNames = names(frame.file),
          after = fs.lstatSync(frame.file, { bigint: true });
        entry.after = metadata(after);
        entry.namesAfterBase64 = encoded(finalNames);
        if (!after.isDirectory() || !equal(before, entry.after) || !sameNames(initial, finalNames))
          invalid(entry, "directory identity/stat/names changed during the single observation");
      } catch (error) {
        invalid(entry, `directory after-read failed: ${String(error)}`);
      }
      continue;
    }
    const entry: JsxCacheEntry = { segmentsBase64: encoded(frame.segments), kind: "unreadable" };
    witness.entries.push(entry);
    try {
      const info = fs.lstatSync(frame.file, { bigint: true });
      entry.before = metadata(info);
      if (info.isDirectory()) {
        entry.kind = "directory";
        const initial = names(frame.file);
        entry.namesBeforeBase64 = encoded(initial);
        stack.push({ ...frame, post: { entry, before: entry.before, names: initial } });
        for (let index = initial.length - 1; index >= 0; index--) {
          const name = initial[index]!;
          stack.push({ file: child(frame.file, name), segments: [...frame.segments, name] });
        }
      } else if (info.isSymbolicLink()) {
        entry.kind = "link";
        const data = fs.readlinkSync(frame.file, { encoding: "buffer" });
        retain(entry, data);
        entry.after = metadata(fs.lstatSync(frame.file, { bigint: true }));
        invalid(entry, "symbolic link text retained; link traversal cannot qualify");
        if (!equal(entry.before, entry.after)) invalid(entry, "link changed during observation");
      } else if (info.isFile()) {
        entry.kind = "file";
        let fd: number | undefined;
        try {
          fd = fs.openSync(
            frame.file,
            constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
          );
          const opened = fs.fstatSync(fd, { bigint: true });
          entry.openedBefore = metadata(opened);
          if (!opened.isFile()) {
            invalid(entry, "opened object is no longer a regular file; it was not read");
          } else {
            const data = fs.readFileSync(fd);
            retain(entry, data);
            const final = fs.fstatSync(fd, { bigint: true });
            entry.openedAfter = metadata(final);
            entry.after = metadata(fs.lstatSync(frame.file, { bigint: true }));
            if (
              !equal(entry.before, entry.openedBefore) ||
              !equal(entry.openedBefore, entry.openedAfter) ||
              !equal(entry.before, entry.after) ||
              BigInt(data.byteLength) !== final.size
            )
              invalid(
                entry,
                "file path/descriptor identity/stat/length changed during observation",
              );
            if (opened.nlink > 1n || final.nlink > 1n)
              invalid(
                entry,
                "hard-linked regular file bytes retained; external aliases cannot be excluded",
              );
          }
        } finally {
          if (fd !== undefined) fs.closeSync(fd);
        }
      } else {
        entry.kind = "special";
        invalid(entry, "special entry metadata retained; device/socket/FIFO was not opened");
      }
    } catch (error) {
      invalid(entry, `entry read/retention failed: ${String(error)}`);
    }
  }
  let manifest: BlobReference | null = null;
  const manifestRetentionErrors: string[] = [];
  try {
    const data = Buffer.from(JSON.stringify(witness, null, 2) + "\n");
    manifest = store.put(data);
    if (manifest.retentionError)
      manifestRetentionErrors.push(`manifest retention refused: ${manifest.retentionError}`);
  } catch (error) {
    manifestRetentionErrors.push(`manifest retention failed: ${String(error)}`);
  }
  const observation = { witness, manifest, manifestRetentionErrors };
  if (witness.invalid.length > 0 || manifestRetentionErrors.length > 0 || manifest === null)
    throw new InvalidJsxCacheWitness(observation);
  return observation;
}
