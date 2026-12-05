/** Source and executable custody shared by workspace capture producers and consumers. */
export type WorkspaceExecution = { runId: number; runAttempt: number };
export type WorkspaceSource = {
  sha: string;
  tree: string;
  files: Record<string, string>;
  rustc: string;
  cargo: string;
  platform: string;
  arch: string;
  workspaceRoot: string;
  runtime: Record<string, string | null>;
  inferredProfileDefaults: unknown;
};
export type WorkspaceReceipt = {
  schema: "vize.typechecker-workspace-receipt";
  version: 1;
  kind: "full-workspace";
  source: WorkspaceSource;
  execution: WorkspaceExecution;
  cargoProfile: "ci";
  nextestVersion: "0.9.146";
  inventorySha256: string;
  rawInventorySha256: string;
  manifestSha256: string;
  ts40MatrixSha256: string;
  binary: {
    id: string;
    package: string;
    name: string;
    listedPath: string;
    path: string;
    sha256: string;
  };
};
export type WorkspaceInventory = {
  source: WorkspaceSource;
  cargoProfile: string;
  rawFile: string;
  rawSha256: string;
  binaries: Array<{
    id: string;
    package: string;
    binary: string;
    cases: Array<{ name: string; ignored: boolean }>;
  }>;
};
