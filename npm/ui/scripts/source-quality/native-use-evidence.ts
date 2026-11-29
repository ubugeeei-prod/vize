import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evidenceVariable } from "./worker-evidence.ts";

const retained = new Set<string>();
const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const digest = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
type Use = { filename: string; source: string; returned: boolean };

/** Called after the real lint invocation, using the token export from the same import. */
export function retainNativeUse(
  token: () => string | null,
  use: Use,
  root = process.env[evidenceVariable],
  sharedObjects: () => readonly string[] = () =>
    (process.report.getReport() as { sharedObjects: string[] }).sharedObjects,
): void {
  if (!root || retained.has(root)) return;
  try {
    const usedToken = token();
    const repeatedToken = token();
    const git = execFileSync("git", ["rev-parse", "HEAD", "HEAD^{tree}"], {
      cwd: repository,
      encoding: "utf8",
    })
      .trim()
      .split("\n");
    const sources = [
      "npm/ui/scripts/lint-sfc.ts",
      "npm/ui/scripts/source-quality/lint-sfc.ts",
      "npm/ui/scripts/source-quality/worker-evidence.ts",
      "npm/ui/scripts/source-quality/native-use-evidence.ts",
      "crates/vize_patina/src/linter/corsa_session/session.rs",
      "crates/vize_patina/src/linter/corsa_session/session/failure_evidence.rs",
      "crates/vize_patina/src/linter/native_type_aware.rs",
      "crates/vize_patina/src/linter/native_type_aware/driver.rs",
    ];
    const packet = {
      schema: "vize.ui.native-use",
      version: 1,
      workerPid: process.pid,
      shard: process.env.VIZE_UI_SFC_LINT_SHARD ?? null,
      observedAt: new Date().toISOString(),
      source: { head: git[0], tree: git[1], expected: process.env.GITHUB_SHA ?? null },
      runId: process.env.GITHUB_RUN_ID ?? null,
      runAttempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
      node: {
        executable: process.execPath,
        version: process.version,
        platform: process.platform,
        arch: process.arch,
      },
      call: {
        export: "lintPatinaSfc",
        filename: use.filename,
        sourceSHA256: digest(use.source),
        returned: use.returned,
      },
      binding: {
        usedToken,
        repeatedToken,
        equal: usedToken === repeatedToken,
        validToken: typeof usedToken === "string" && /^[0-9a-f]{32}$/u.test(usedToken),
      },
      sourceFiles: Object.fromEntries(
        sources.map((file) => [file, digest(fs.readFileSync(path.join(repository, file)))]),
      ),
      sharedObjectCandidates: sharedObjects()
        .filter((file) => /[/\\]vize-vitrine[^/\\]*\.node$/u.test(file))
        .map(fileIdentity),
      authority:
        "token from the already imported binding after its real lint call; shared-object path candidates and current disk identities are separate observations",
      loadedImageSHA256: null,
      corsaChildWaitStatus: null,
      corsaLoadedImageIdentity: null,
      rpcFrameEndpoints: null,
      nativeQualification: false,
      lifecycleQualification: false,
    };
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(
      path.join(root, `worker-${process.pid}-native-use.json`),
      JSON.stringify(packet, null, 2) + "\n",
      { flag: "wx" },
    );
    retained.add(root);
  } catch {
    // Native use and the original lint failure remain authoritative if capture fails.
  }
}

function fileIdentity(file: string) {
  try {
    const fd = fs.openSync(file, "r");
    try {
      const before = fs.fstatSync(fd, { bigint: true });
      const hash = createHash("sha256");
      const block = Buffer.allocUnsafe(65_536);
      for (;;) {
        const bytes = fs.readSync(fd, block);
        if (!bytes) break;
        hash.update(block.subarray(0, bytes));
      }
      const after = fs.fstatSync(fd, { bigint: true });
      return {
        path: file,
        realpath: fs.realpathSync(file),
        device: String(before.dev),
        inode: String(before.ino),
        bytes: String(before.size),
        modifiedNs: String(before.mtimeNs),
        sha256: hash.digest("hex"),
        metadataStable:
          before.size === after.size &&
          before.mtimeNs === after.mtimeNs &&
          before.ino === after.ino,
        authority: "current opened disk file; not a loaded-memory digest",
      };
    } finally {
      fs.closeSync(fd);
    }
  } catch (error) {
    return { path: file, unavailable: error instanceof Error ? error.message : "UNKNOWN" };
  }
}
