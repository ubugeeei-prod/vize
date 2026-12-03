/** Final artifact custody only: collect registered preserved roots; never execute or clean them. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  TRANSACTIONAL_CACHE_POLICY,
  captureLinkLiteral,
  type LinkCustody,
  type ErrorDetail,
} from "./transactional-cache.ts";

type Issue = { stage: string; path: string | null; error: ErrorDetail };
type Identity = { dev: number; ino: number; mode: number };
type Registration = {
  root: string;
  owner: string;
  roots: Record<string, string>;
  cacheRootIdentity: Identity;
  records: string[];
};
type Member = {
  path: string;
  kind: "file" | "directory" | "symlink" | "unknown";
  state: "copied-verified" | "visited" | "recorded-only" | "failed";
  bytes?: number;
  sha256?: string;
  copy?: string;
  quarantine?: string;
  target?: string;
  link?: LinkCustody;
  receiptKey?: string;
  error?: ErrorDetail;
};
export type PackagedOwner = {
  root: string;
  owner: string;
  status:
    | "already-removed"
    | "packaged"
    | "partial"
    | "refused-live-or-unknown"
    | "refused-identity"
    | "missing-preserved-root";
  rootPreserved: boolean;
  identityVerified: boolean;
  rawComplete: boolean;
  files: Member[];
  issues: Issue[];
  metadataCopies: { source: string; copy: string; sha256: string; bytes: number }[];
  inventoryPath: string | null;
  qualificationCredit: false;
};
export type PackagingReport = {
  schema: "vize.project-discovery.preserved-cache-packaging";
  version: 1;
  evidenceRoot: string;
  selectedRoots: string[];
  absentSelectedRoots: string[];
  outputRoot: string;
  owners: PackagedOwner[];
  issues: Issue[];
  failed: boolean;
  aggregatePath: string | null;
  actualRootsDeleted: 0;
  nativeOrProductInvocations: 0;
  qualificationCredit: false;
};
export type PackagingControls = {
  beforeList?: (directory: string) => void;
  beforeRead?: (source: string) => void;
  beforeCopy?: (source: string, destination: string) => void;
  afterCopy?: (source: string, destination: string) => void;
  beforeReceipt?: (destination: string, kind: string) => void;
};
type Options = {
  evidenceRoot: string;
  selectedRoots: string[];
  outputRoot?: string;
  controls?: PackagingControls;
};
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const detail = (error: unknown): ErrorDetail =>
  error instanceof Error
    ? { name: error.name, message: error.message, ...(error.stack ? { stack: error.stack } : {}) }
    : { name: typeof error, message: String(error) };
const absolute = (value: unknown): value is string =>
  typeof value === "string" && path.isAbsolute(value) && path.resolve(value) === value;
const identity = (value: unknown): value is Identity =>
  object(value) &&
  [value.dev, value.ino, value.mode].every(
    (part) => typeof part === "number" && Number.isSafeInteger(part) && part >= 0,
  );
function outside(root: string, file: string): boolean {
  const local = path.relative(root, file);
  return path.isAbsolute(local) || local === ".." || local.startsWith(`..${path.sep}`);
}
function same(before: fs.Stats, after: fs.Stats): void {
  for (const key of ["dev", "ino", "mode", "size", "mtimeMs", "ctimeMs"] as const)
    assert.equal(after[key], before[key], `stable packaging ${key}`);
}
function read(file: string, controls?: PackagingControls): Buffer {
  controls?.beforeRead?.(file);
  const named = fs.lstatSync(file);
  assert(named.isFile() && !named.isSymbolicLink());
  const descriptor = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const before = fs.fstatSync(descriptor);
    same(named, before);
    const bytes = fs.readFileSync(descriptor);
    same(before, fs.fstatSync(descriptor));
    same(before, fs.lstatSync(file));
    assert.equal(bytes.length, before.size);
    return bytes;
  } finally {
    fs.closeSync(descriptor);
  }
}
function directories(owner: string, directory: string): void {
  assert(directory === owner || !outside(owner, directory));
  let current = owner;
  const check = () => {
    const info = fs.lstatSync(current);
    assert(info.isDirectory() && !info.isSymbolicLink());
  };
  check();
  for (const name of path.relative(owner, directory).split(path.sep).filter(Boolean)) {
    assert(name !== ".." && name !== ".");
    current = path.join(current, name);
    try {
      fs.mkdirSync(current, { mode: 0o700 });
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    }
    check();
  }
}
function copy(owner: string, destination: string, bytes: Buffer): void {
  directories(owner, path.dirname(destination));
  const descriptor = fs.openSync(
    destination,
    fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW,
    0o600,
  );
  let stat: fs.Stats;
  try {
    fs.writeFileSync(descriptor, bytes);
    fs.fsyncSync(descriptor);
    stat = fs.fstatSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
  const actual = read(destination);
  same(stat, fs.lstatSync(destination));
  assert.equal(actual.length, bytes.length);
  assert.equal(digest(actual), digest(bytes));
}
function parse(bytes: Buffer): unknown {
  const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  return value;
}
function isRegistration(
  value: unknown,
): value is Omit<Registration, "records"> & Record<string, unknown> {
  return (
    object(value) &&
    object(value.policy) &&
    value.policy.id === TRANSACTIONAL_CACHE_POLICY.id &&
    value.emptyBefore === true &&
    typeof value.startedAt === "string" &&
    absolute(value.root) &&
    absolute(value.owner) &&
    object(value.roots) &&
    identity(value.cacheRootIdentity) &&
    Object.values(value.roots).every((item) => typeof item === "string")
  );
}
function fixedReceipt(name: string): boolean {
  return (
    [
      "started.json",
      "after.json",
      "terminal.json",
      "pending-oracle.json",
      "oracle-custody.json",
      "oracle-release-intent.json",
      "oracle-terminal.json",
    ].includes(name) || /^(?:native-outcome|forced)-\d{3,}\.json$/u.test(name)
  );
}
function recoveryReceipt(name: string): boolean {
  return /^cache-recovery-vize-observer-cache-[A-Za-z0-9]+-\d{3,}\.json$/u.test(name);
}
function trustworthyOutcome(value: unknown, owner: Registration): value is Record<string, unknown> {
  return (
    object(value) &&
    object(value.policy) &&
    value.policy.id === TRANSACTIONAL_CACHE_POLICY.id &&
    value.root === owner.root &&
    value.owner === owner.owner &&
    identity(value.cacheRootIdentity) &&
    value.cacheRootIdentity.dev === owner.cacheRootIdentity.dev &&
    value.cacheRootIdentity.ino === owner.cacheRootIdentity.ino &&
    value.cacheRootIdentity.mode === owner.cacheRootIdentity.mode &&
    ["sealed", "pending-oracle", "closed"].includes(String(value.phase)) &&
    typeof value.nativeWork === "number" &&
    Number.isSafeInteger(value.nativeWork) &&
    value.nativeWork >= 0 &&
    Array.isArray(value.files) &&
    Array.isArray(value.captureErrors) &&
    Array.isArray(value.checkpoints)
  );
}
/** Explicit selected prefixes only. Missing not-started selections are recorded, not searched elsewhere. */
export async function packagePreservedOwners(options: Options): Promise<PackagingReport> {
  const requestedEvidenceRoot = path.resolve(options.evidenceRoot);
  fs.mkdirSync(requestedEvidenceRoot, { recursive: true });
  const evidenceRoot = fs.realpathSync(requestedEvidenceRoot);
  const physicalChild = (input: string): string => {
    const requested = path.resolve(input);
    const from = !outside(evidenceRoot, requested) ? evidenceRoot : requestedEvidenceRoot;
    assert(
      requested !== from && !outside(from, requested),
      "selected path must be a proper child of specified evidence root",
    );
    return path.join(evidenceRoot, path.relative(from, requested));
  };
  const requestedOutput = physicalChild(
    options.outputRoot ?? path.join(evidenceRoot, "preserved-cache-packaging"),
  );
  assert(!fs.existsSync(requestedOutput), "new packaging owner");
  fs.mkdirSync(requestedOutput, { recursive: true, mode: 0o700 });
  const outputRoot = fs.realpathSync(requestedOutput);
  const issues: Issue[] = [],
    owners: PackagedOwner[] = [],
    absentSelectedRoots: string[] = [],
    selectedRoots: string[] = [],
    registrations = new Map<string, Registration>();
  let recovery = 0;
  const add = (list: Issue[], stage: string, file: string | null, error: unknown) =>
    list.push({ stage, path: file, error: detail(error) });
  function receipt(
    destination: string,
    kind: string,
    build: () => unknown,
    localIssues: Issue[],
  ): string | null {
    try {
      options.controls?.beforeReceipt?.(destination, kind);
      copy(outputRoot, destination, Buffer.from(`${JSON.stringify(build(), null, 2)}\n`));
      return destination;
    } catch (error) {
      add(localIssues, `receipt:${kind}`, destination, error);
      const fallback = path.join(
        evidenceRoot,
        `preserved-packaging-recovery-${String(recovery++).padStart(5, "0")}.json`,
      );
      try {
        copy(evidenceRoot, fallback, Buffer.from(`${JSON.stringify(build(), null, 2)}\n`));
        return fallback;
      } catch (secondary) {
        add(localIssues, `recovery-receipt:${kind}`, fallback, secondary);
        return null;
      }
    }
  }
  const candidateRecords: string[] = [];
  function discover(directory: string): void {
    let names: string[];
    try {
      options.controls?.beforeList?.(directory);
      const info = fs.lstatSync(directory);
      assert(info.isDirectory() && !info.isSymbolicLink());
      names = fs.readdirSync(directory).sort();
    } catch (error) {
      add(issues, "discover-directory", directory, error);
      return;
    }
    for (const name of names) {
      const file = path.join(directory, name);
      if (file === outputRoot) continue;
      try {
        const info = fs.lstatSync(file);
        if (info.isSymbolicLink()) continue;
        if (info.isDirectory()) discover(file);
        else if (info.isFile() && (name === "started.json" || recoveryReceipt(name)))
          candidateRecords.push(file);
      } catch (error) {
        add(issues, "discover-entry", file, error);
      }
    }
  }
  for (const input of options.selectedRoots) {
    let selected = path.resolve(input);
    try {
      selected = physicalChild(input);
      let selectedInfo: fs.Stats;
      try {
        selectedInfo = fs.lstatSync(selected);
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") {
          absentSelectedRoots.push(selected);
          continue;
        }
        throw error;
      }
      assert(
        selectedInfo.isDirectory() && !selectedInfo.isSymbolicLink(),
        "selected prefix must be an actual directory",
      );
      const actual = fs.realpathSync(selected);
      assert.equal(actual, selected, "selected prefix physical path");
      assert(!selectedRoots.includes(selected), "duplicate selected prefix");
      selectedRoots.push(selected);
      discover(selected);
    } catch (error) {
      add(issues, "selected-prefix", selected, error);
    }
  }
  for (const file of candidateRecords) {
    try {
      const bytes = read(file, options.controls);
      const retained = path.join(
        outputRoot,
        "discovery-receipts",
        `${String(candidateRecords.indexOf(file)).padStart(5, "0")}-${path.basename(file)}.bin`,
      );
      try {
        options.controls?.beforeCopy?.(file, retained);
        copy(outputRoot, retained, bytes);
        options.controls?.afterCopy?.(file, retained);
        assert.equal(digest(read(retained)), digest(bytes));
      } catch (error) {
        add(issues, "registration-raw-copy", file, error);
        copy(
          outputRoot,
          path.join(
            outputRoot,
            `discovery-quarantine-${String(candidateRecords.indexOf(file)).padStart(5, "0")}-${digest(bytes)}.bin`,
          ),
          bytes,
        );
      }
      const value = parse(bytes);
      if (!isRegistration(value)) {
        if (
          object(value) &&
          object(value.policy) &&
          value.policy.id === TRANSACTIONAL_CACHE_POLICY.id &&
          (path.basename(file) === "started.json" || "emptyBefore" in value || "startedAt" in value)
        )
          throw new Error(
            "current-policy started registration lacks required exact owner/root identity",
          );
        continue;
      }
      const owner = fs.realpathSync(value.owner);
      assert.equal(owner, value.owner);
      assert(
        selectedRoots.some((selected) => owner === selected || !outside(selected, owner)),
        "registration belongs to explicitly selected prefix",
      );
      if (path.basename(file) === "started.json")
        assert.equal(
          path.dirname(file),
          owner,
          "started receipt directory owns exact registration",
        );
      else
        assert.equal(
          path.dirname(file),
          path.dirname(owner),
          "fallback started receipt belongs to exact owner parent",
        );
      assert(
        /^vize-observer-cache-[A-Za-z0-9]+$/u.test(path.basename(value.root)),
        "exact owned root prefix",
      );
      assert.equal(value.cacheRootIdentity.mode & 0o777, 0o700, "registered owner mode");
      assert.equal(value.cacheRootIdentity.mode & fs.constants.S_IFMT, fs.constants.S_IFDIR);
      const expectedRoots = {
        VIZE_CANON_CACHE_ROOT: path.join(value.root, "canon"),
        XDG_CACHE_HOME: path.join(value.root, "xdg"),
        TMPDIR: path.join(value.root, "tmp"),
        TMP: path.join(value.root, "tmp"),
        TEMP: path.join(value.root, "tmp"),
      };
      assert.deepEqual(value.roots, expectedRoots);
      assert(outside(value.root, owner) && outside(value.root, outputRoot));
      const prior = registrations.get(owner);
      if (prior) {
        assert.equal(prior.root, value.root);
        assert.deepEqual(prior.cacheRootIdentity, value.cacheRootIdentity);
        prior.records.push(file);
      } else
        registrations.set(owner, {
          root: value.root,
          owner,
          roots: expectedRoots,
          cacheRootIdentity: value.cacheRootIdentity,
          records: [file],
        });
    } catch (error) {
      add(issues, "registration", file, error);
    }
  }
  const usedRoots = new Set<string>();
  for (const registration of registrations.values()) {
    const ownerIndex = owners.length,
      ownerOutput = path.join(outputRoot, "owners", String(ownerIndex).padStart(5, "0"));
    const result: PackagedOwner = {
      root: registration.root,
      owner: registration.owner,
      status: "partial",
      rootPreserved: true,
      identityVerified: false,
      rawComplete: false,
      files: [],
      issues: [],
      metadataCopies: [],
      inventoryPath: null,
      qualificationCredit: false,
    };
    owners.push(result);
    const documents: unknown[] = [];
    try {
      const records = new Set(registration.records);
      for (const name of fs.readdirSync(registration.owner))
        if (fixedReceipt(name)) records.add(path.join(registration.owner, name));
      for (const name of fs.readdirSync(path.dirname(registration.owner)))
        if (
          recoveryReceipt(name) &&
          name.startsWith(`cache-recovery-${path.basename(registration.root)}-`)
        )
          records.add(path.join(path.dirname(registration.owner), name));
      for (const file of [...records].sort()) {
        let bytes: Buffer | undefined;
        try {
          bytes = read(file, options.controls);
          const destination = path.join(
            ownerOutput,
            "receipts",
            `${String(result.metadataCopies.length).padStart(3, "0")}-${path.basename(file)}`,
          );
          options.controls?.beforeCopy?.(file, destination);
          copy(outputRoot, destination, bytes);
          options.controls?.afterCopy?.(file, destination);
          assert.equal(digest(read(destination)), digest(bytes));
          result.metadataCopies.push({
            source: file,
            copy: destination,
            sha256: digest(bytes),
            bytes: bytes.length,
          });
          documents.push(parse(bytes));
        } catch (error) {
          add(result.issues, "owner-metadata", file, error);
          if (bytes)
            try {
              const target = path.join(
                outputRoot,
                "metadata-quarantine",
                `${String(ownerIndex).padStart(5, "0")}-${String(result.issues.length).padStart(4, "0")}-${digest(bytes)}.bin`,
              );
              copy(outputRoot, target, bytes);
              result.metadataCopies.push({
                source: file,
                copy: target,
                sha256: digest(bytes),
                bytes: bytes.length,
              });
              documents.push(parse(bytes));
            } catch (secondary) {
              add(result.issues, "metadata-quarantine", file, secondary);
            }
        }
      }
      assert(
        !usedRoots.has(registration.root),
        "same actual root cannot belong to multiple registered owners",
      );
      usedRoots.add(registration.root);
      const settled = documents.filter((document) => trustworthyOutcome(document, registration));
      let rootInfo: fs.Stats | null = null;
      try {
        rootInfo = fs.lstatSync(registration.root);
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      }
      if (rootInfo === null) {
        result.rootPreserved = false;
        if (
          settled.some(
            (document) =>
              object(document) && document.removed === true && document.nativeWork === 0,
          )
        ) {
          result.status = "already-removed";
          result.rawComplete = false;
        } else {
          result.status = "missing-preserved-root";
          add(
            result.issues,
            "missing-preserved-root",
            registration.root,
            new Error("registered actual root is missing without verified removal receipt"),
          );
        }
      } else if (
        !rootInfo.isDirectory() ||
        rootInfo.isSymbolicLink() ||
        fs.realpathSync(registration.root) !== registration.root ||
        rootInfo.dev !== registration.cacheRootIdentity.dev ||
        rootInfo.ino !== registration.cacheRootIdentity.ino ||
        rootInfo.mode !== registration.cacheRootIdentity.mode
      ) {
        result.rootPreserved =
          rootInfo.isDirectory() &&
          !rootInfo.isSymbolicLink() &&
          rootInfo.dev === registration.cacheRootIdentity.dev &&
          rootInfo.ino === registration.cacheRootIdentity.ino;
        result.status = "refused-identity";
        add(
          result.issues,
          "root-identity",
          registration.root,
          new Error(
            "registered dev/ino/mode/physical directory identity differs; no actual-root reads",
          ),
        );
      } else if (
        settled.length === 0 ||
        settled.some((document) => object(document) && document.nativeWork !== 0)
      ) {
        result.identityVerified = true;
        result.status = "refused-live-or-unknown";
        add(
          result.issues,
          "native-not-proven-quiescent",
          registration.root,
          new Error(
            "no trustworthy sealed terminal/pending outcome with zero native work; actual root not scanned",
          ),
        );
      } else {
        result.identityVerified = true;
        let rawFailures = 0;
        const walk = (directory: string): void => {
          let names: string[], before: fs.Stats;
          try {
            options.controls?.beforeList?.(directory);
            before = fs.lstatSync(directory);
            assert(before.isDirectory() && !before.isSymbolicLink());
            names = fs.readdirSync(directory).sort();
          } catch (error) {
            rawFailures++;
            add(result.issues, "actual-directory", directory, error);
            result.files.push({
              path: path.relative(registration.root, directory) || ".",
              kind: "directory",
              state: "failed",
              error: detail(error),
            });
            return;
          }
          for (const name of names) {
            const source = path.join(directory, name),
              local = path.relative(registration.root, source);
            let bytes: Buffer | undefined;
            const member: Member = { path: local, kind: "unknown", state: "failed" };
            result.files.push(member);
            try {
              assert(local && !path.isAbsolute(local) && !local.split(path.sep).includes(".."));
              const info = fs.lstatSync(source);
              if (info.isDirectory()) {
                member.kind = "directory";
                member.state = "visited";
                walk(source);
                continue;
              }
              if (info.isSymbolicLink()) {
                member.kind = "symlink";
                member.state = "recorded-only";
                member.link = captureLinkLiteral(source, info);
                member.target = Buffer.from(member.link.targetBase64, "base64").toString("utf8"); // Display only.
                if (name.endsWith(".tsbuildinfo")) {
                  rawFailures++;
                  add(
                    result.issues,
                    "native-symlink-not-witness",
                    source,
                    new Error(
                      "native witness link recorded literally with zero outside-byte or native-witness credit",
                    ),
                  );
                }
                continue;
              }
              assert(info.isFile(), "unsupported actual cache member");
              member.kind = "file";
              bytes = read(source, options.controls);
              const destination = path.join(ownerOutput, "actual-root", local);
              options.controls?.beforeCopy?.(source, destination);
              copy(outputRoot, destination, bytes);
              options.controls?.afterCopy?.(source, destination);
              assert.equal(digest(read(destination)), digest(bytes), "packaged raw copy readback");
              member.state = "copied-verified";
              member.copy = destination;
              member.bytes = bytes.length;
              member.sha256 = digest(bytes);
            } catch (error) {
              rawFailures++;
              member.error = detail(error);
              add(result.issues, "actual-member", source, error);
              if (bytes)
                try {
                  const destination = path.join(
                    outputRoot,
                    "quarantine",
                    `${String(ownerIndex).padStart(5, "0")}-${String(result.files.length).padStart(5, "0")}-${digest(bytes)}.bin`,
                  );
                  copy(outputRoot, destination, bytes);
                  member.quarantine = destination;
                  member.bytes = bytes.length;
                  member.sha256 = digest(bytes);
                } catch (secondary) {
                  add(result.issues, "actual-quarantine", source, secondary);
                }
            }
            if (
              bytes &&
              (member.copy || member.quarantine) &&
              name.endsWith(".receipt.tsbuildinfo")
            )
              try {
                const value = parse(bytes);
                assert(object(value) && typeof value.key === "string" && value.key.length > 0);
                member.receiptKey = value.key;
              } catch (error) {
                add(result.issues, "native-receipt-metadata", source, error);
              }
          }
          try {
            same(before, fs.lstatSync(directory));
          } catch (error) {
            rawFailures++;
            add(result.issues, "actual-directory-identity", directory, error);
          }
        };
        walk(registration.root);
        result.rawComplete = rawFailures === 0;
        result.status = result.issues.length ? "partial" : "packaged";
      }
    } catch (error) {
      add(result.issues, "owner-packaging", registration.root, error);
    }
    if (result.identityVerified)
      try {
        const after = fs.lstatSync(registration.root);
        assert(after.isDirectory() && !after.isSymbolicLink());
        assert.equal(after.dev, registration.cacheRootIdentity.dev);
        assert.equal(after.ino, registration.cacheRootIdentity.ino);
        assert.equal(after.mode, registration.cacheRootIdentity.mode);
      } catch (error) {
        result.rootPreserved = false;
        result.rawComplete = false;
        result.status = "partial";
        add(result.issues, "root-after-packaging", registration.root, error);
      }
    result.inventoryPath = receipt(
      path.join(ownerOutput, "inventory.json"),
      "owner-inventory",
      () => ({
        registration,
        ...result,
        status: result.issues.length && result.status === "packaged" ? "partial" : result.status,
        packagingOnly: true,
      }),
      result.issues,
    );
    if (result.issues.length && result.status === "packaged") result.status = "partial";
  }
  const report: PackagingReport = {
    schema: "vize.project-discovery.preserved-cache-packaging",
    version: 1,
    evidenceRoot,
    selectedRoots,
    absentSelectedRoots,
    outputRoot,
    owners,
    issues,
    failed: false,
    aggregatePath: null,
    actualRootsDeleted: 0,
    nativeOrProductInvocations: 0,
    qualificationCredit: false,
  };
  const snapshot = () => ({
    ...report,
    failed: issues.length > 0 || owners.some((owner) => owner.issues.length > 0),
    packagingOnly: true,
  });
  report.aggregatePath = receipt(
    path.join(outputRoot, "aggregate.json"),
    "aggregate",
    snapshot,
    issues,
  );
  report.failed = issues.length > 0 || owners.some((owner) => owner.issues.length > 0);
  return report;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const selectedRoots = process.argv.slice(2);
  assert(selectedRoots.length > 0, "pass explicit current invocation evidence prefixes");
  const report = await packagePreservedOwners({
    evidenceRoot: path.resolve("evidence"),
    selectedRoots,
  });
  process.stdout.write(
    `${JSON.stringify({ registeredOwners: report.owners.length, failed: report.failed, aggregatePath: report.aggregatePath, qualificationCredit: false })}\n`,
  );
  process.exitCode = report.failed ? 1 : 0;
}
