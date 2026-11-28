import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const checksum = "22e18b0f0062d30d4230b2e85ff77fdfe4326feb054b9783a3460d8435c8ab91";
const source = 'source = "registry+https://github.com/rust-lang/crates.io-index"\n';
const entry = `[[package]]
name = "rayon-core"
version = "1.13.0"
${source}checksum = "${checksum}"
dependencies = [
 "crossbeam-deque",
 "crossbeam-utils",
]
`;
const localEntry = entry.replace(source, "").replace(`checksum = "${checksum}"\n`, "");
const forkPath = "upstream/forks/rayon-core-quiescent";

/** No package, version, dependency edge, or unrelated source may change. */
export function assertLockDelta(base: string, head: string): "identical" | "rayon-source" {
  if (base === head) return "identical";
  assert.equal(base.split(entry).length, 2, "baseline must contain exactly the pinned rayon-core");
  assert.equal(
    head,
    base.replace(entry, localEntry),
    "only the audited rayon-core source may change",
  );
  return "rayon-source";
}

const sleepyHint = `        // This relaxed snapshot is only a scheduling hint. When every worker
        // appears inactive, repeated full-pool searches have no observed
        // producer to wait for. Enter the existing sleepy protocol sooner;
        // its announcement, subsequent search, latch, event-counter and final
        // injected-job checks remain authoritative even if this hint is stale.
        if idle_state.rounds < ROUNDS_UNTIL_SLEEPY
            && self.counters.load(Ordering::Relaxed).inactive_threads()
                == self.worker_sleep_states.len()
        {
            idle_state.rounds = ROUNDS_UNTIL_SLEEPY;
        }
`;
const testModule = "#[cfg(test)]\nmod quiescent_tests;\n\n";
const workspace = "\n# Keep this verified fork outside the product workspace.\n[workspace]\n";
const hash = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

function removeOnce(value: string, removed: string): string {
  assert.equal(
    value.split(removed).length,
    2,
    "the reviewed source change must occur exactly once",
  );
  return value.replace(removed, "");
}

/** Authenticate unchanged upstream source and invert only the reviewed patch. */
export function assertForkSources(root: string): void {
  const directory = path.join(root, forkPath);
  const manifestBytes = fs.readFileSync(path.join(directory, "UPSTREAM-CHECKSUMS.json"));
  assert.equal(
    hash(manifestBytes),
    "57aac5693145a8934f8fdad8205892752d61eb80a3804d8b2b08b2225308aa2a",
  );
  const manifest = JSON.parse(manifestBytes.toString("utf8")) as {
    package: string;
    files: Record<string, string>;
  };
  assert.equal(manifest.package, checksum);
  assert.equal(Object.keys(manifest.files).length, 42);
  for (const [name, expected] of Object.entries(manifest.files)) {
    assert(/^[a-f0-9]{64}$/u.test(expected));
    assert(!path.isAbsolute(name) && !name.split("/").includes(".."));
    let bytes = fs.readFileSync(path.join(directory, name));
    if (name === "src/sleep/mod.rs") {
      bytes = Buffer.from(removeOnce(removeOnce(bytes.toString("utf8"), sleepyHint), testModule));
    } else if (name === "Cargo.toml") {
      bytes = Buffer.from(
        removeOnce(removeOnce(bytes.toString("utf8"), "publish = false\n"), workspace),
      );
    }
    assert.equal(hash(bytes), expected, `upstream ${name} must retain its complete original bytes`);
  }
}

export function auditDependencies(baseRoot: string, headRoot: string) {
  const base = fs.readFileSync(path.join(baseRoot, "Cargo.lock"), "utf8");
  const head = fs.readFileSync(path.join(headRoot, "Cargo.lock"), "utf8");
  const mode = assertLockDelta(base, head);
  if (mode === "rayon-source") {
    assertForkSources(headRoot);
    const manifest = fs.readFileSync(path.join(headRoot, "Cargo.toml"), "utf8");
    assert(manifest.includes(`[patch.crates-io]\nrayon-core = { path = "${forkPath}" }`));
  }
  return {
    mode,
    baseSha256: hash(Buffer.from(base)),
    headSha256: hash(Buffer.from(head)),
    checksum,
  };
}
