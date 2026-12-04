/** Finally-only boundary checks; secondary failures cannot erase the primary observation. */
import fs from "node:fs";
import path from "node:path";
import { fileIdentity, sameIdentity, sourceBoundary } from "./capture-callable-props-source.ts";

export function captureFailure(error: unknown): string {
  if (error instanceof Error && /^[a-z][a-z0-9-]{1,80}$/u.test(error.message)) return error.message;
  return "unexpected-observation-error";
}
export function ownerCaptureBoundary(
  root: string,
  source: string,
  before: ReturnType<typeof sourceBoundary> | null,
  binary: { binary: string; identity: ReturnType<typeof fileIdentity> },
  provider: { path: string; identity: ReturnType<typeof fileIdentity> } | null,
): void {
  sameIdentity(binary.identity, fileIdentity(binary.binary), "binary-changed-during-capture");
  sameIdentity(before, sourceBoundary(root, source), "source-or-formal-reference-changed");
  if (provider)
    sameIdentity(provider.identity, fileIdentity(provider.path), "corsa-provider-changed");
}
export function afterCaptureBoundaries(options: {
  root: string;
  evidence: string;
  source: string;
  before: ReturnType<typeof sourceBoundary> | null;
  metadata: ReturnType<typeof fileIdentity> | null;
  node: ReturnType<typeof fileIdentity> | null;
  selected: ReadonlyMap<string, { binary: string; identity: ReturnType<typeof fileIdentity> }>;
  provider: { path: string; identity: ReturnType<typeof fileIdentity> } | null;
  stableGroups: boolean;
}): {
  attempted: true;
  stableGroups: boolean;
  after: ReturnType<typeof sourceBoundary> | null;
  metadata: ReturnType<typeof fileIdentity> | null;
  binaries: Record<string, ReturnType<typeof fileIdentity>>;
  node: ReturnType<typeof fileIdentity> | null;
  failures: string[];
} {
  const failures: string[] = [];
  let after: ReturnType<typeof sourceBoundary> | null = null;
  let metadata: ReturnType<typeof fileIdentity> | null = null,
    node: ReturnType<typeof fileIdentity> | null = null;
  const binaries: Record<string, ReturnType<typeof fileIdentity>> = {};
  const attempt = (run: () => void) => {
    try {
      run();
    } catch (error) {
      failures.push(captureFailure(error));
    }
  };
  if (!options.stableGroups) failures.push("after-boundary-refused-active-or-unknown-group");
  else {
    if (options.before)
      attempt(() => {
        after = sourceBoundary(options.root, options.source);
        sameIdentity(options.before, after, "source-or-formal-reference-changed");
      });
    if (options.metadata)
      attempt(() => {
        metadata = fileIdentity(path.join(options.evidence, "cargo.jsonl"));
        sameIdentity(options.metadata, metadata, "cargo-metadata-changed");
      });
    for (const [id, binary] of options.selected)
      attempt(() => {
        binaries[id] = fileIdentity(binary.binary);
        sameIdentity(binary.identity, binaries[id], "binary-changed-during-capture");
      });
    if (options.provider)
      attempt(() =>
        sameIdentity(
          options.provider!.identity,
          fileIdentity(options.provider!.path),
          "corsa-provider-changed",
        ),
      );
    if (options.node)
      attempt(() => {
        node = fileIdentity(fs.realpathSync(process.execPath));
        sameIdentity(options.node, node, "node-interpreter-changed");
      });
  }
  return {
    attempted: true,
    stableGroups: options.stableGroups,
    after,
    metadata,
    binaries,
    node,
    failures,
  };
}
