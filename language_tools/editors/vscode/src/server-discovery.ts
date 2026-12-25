import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { workspace, type ExtensionContext } from "vscode";
import { parseVizeVersion, serverMatchesExtension } from "./extension-core.js";
import { downloadFile } from "./release-download.js";
import { extractReleaseArchive, releaseServerExecutables } from "./release-archive.js";
import { pruneDownloadedServerVersions } from "./server-cache.js";
import { trustedServerPath, workspaceDevServerPaths } from "./server-trust.js";
import { serverInvocation } from "./server-command.js";
import {
  discoverWorkspaceServers,
  existingPaths,
  workspaceServerProbePaths,
} from "./workspace-server.js";
import { inspectWorkspaceServerProtocol } from "./workspace-server-protocol.js";
import type {
  ExtensionRuntimeState,
  InspectedServerCandidate,
  ReleaseServerTarget,
  ServerCandidate,
  VizeStatus,
} from "./server-state-types.js";

const execFileAsync = promisify(execFile);

/** The Vize release of this build; a prerelease names it beside its numeric `version`. */
export function getExtensionVersion(context: ExtensionContext): string | undefined {
  const manifest = context.extension.packageJSON as { releaseVersion?: unknown; version?: unknown };
  const version = manifest.releaseVersion ?? manifest.version;
  return typeof version === "string" ? version : undefined;
}

/** Candidate inspection and verified release installation retain generation admission. */
export function createServerDiscovery(
  state: ExtensionRuntimeState,
  updateStatusBar: (status: VizeStatus, detail: string) => void,
  warnAboutVersionMismatch: (
    candidate: InspectedServerCandidate,
    version?: string,
  ) => Promise<void>,
) {
  async function findServerPath(
    context: ExtensionContext,
    config: ReturnType<typeof workspace.getConfiguration>,
    generation: number,
    workspaceFailure?: string,
    probeRelease = false,
  ): Promise<string | undefined> {
    const exeName = process.platform === "win32" ? "vize.exe" : "vize";
    const expectedVersion = getExtensionVersion(context);
    let workspaceFallbackReason = workspaceFailure;
    state.selectedServerCandidate = undefined;

    const folders = (workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
    const local =
      !workspaceFailure && config.get<boolean>("server.preferWorkspace", true)
        ? discoverWorkspaceServers(
            folders,
            workspace.isTrusted,
            process.platform,
            workspace.isTrusted
              ? await existingPaths(workspaceServerProbePaths(folders))
              : undefined,
          )
        : undefined;
    if (generation !== state.configurationSyncGeneration) return undefined;
    workspaceFallbackReason ??= local?.reason;

    function select(candidate: InspectedServerCandidate): string {
      const selected = {
        ...candidate,
        ...(workspaceFallbackReason ? { workspaceFallbackReason } : {}),
      };
      logSelectedServer(selected, expectedVersion);
      state.selectedServerCandidate = selected;
      return selected.path;
    }

    const configuredPath = resolveTrustedServerPath(config);
    if (configuredPath) {
      if (fs.existsSync(configuredPath)) {
        const candidate = await inspectServerCandidate({
          path: configuredPath,
          source: "configured",
        });
        if (generation !== state.configurationSyncGeneration) return undefined;
        void warnAboutVersionMismatch(candidate, expectedVersion);
        return select(candidate);
      }

      state.outputChannel.appendLine(`Configured server path does not exist: ${configuredPath}`);
    }

    if (local) {
      workspaceFallbackReason = local.reason;
      for (const server of local.candidates) {
        const candidate = await inspectServerCandidate(server);
        if (generation !== state.configurationSyncGeneration) return undefined;
        try {
          if (!candidate.version)
            throw new Error(candidate.versionError ?? "Unrecognized Vize version");
          await inspectWorkspaceServerProtocol(candidate.path);
          if (generation !== state.configurationSyncGeneration) return undefined;
          return select(candidate);
        } catch (error) {
          workspaceFallbackReason = `Workspace server ${candidate.path} (${candidate.version ?? "unknown version"}) is unavailable or incompatible: ${String(error)}`;
        }
        if (generation !== state.configurationSyncGeneration) return undefined;
      }
    }

    const candidates = await inspectServerCandidates(
      await collectServerCandidates(context, exeName),
    );
    if (generation !== state.configurationSyncGeneration) return undefined;

    if (expectedVersion) {
      const matchingCandidate = candidates.find(
        (candidate) =>
          candidate.version !== undefined &&
          serverMatchesExtension(candidate.version, expectedVersion),
      );
      if (matchingCandidate) {
        return select(matchingCandidate);
      }

      const releaseCandidate = await resolveReleaseServerCandidate(
        context,
        exeName,
        expectedVersion,
        generation,
        probeRelease,
      );
      if (generation !== state.configurationSyncGeneration) return undefined;
      if (releaseCandidate) {
        return select(releaseCandidate);
      }
    }

    const fallbackCandidate = candidates[0];
    if (fallbackCandidate) {
      void warnAboutVersionMismatch(fallbackCandidate, expectedVersion);
      return select(fallbackCandidate);
    }

    if (workspaceFallbackReason) state.outputChannel.appendLine(workspaceFallbackReason);
    state.outputChannel.appendLine("Server not found in any location");
    return undefined;
  }

  async function collectServerCandidates(
    context: ExtensionContext,
    exeName: string,
  ): Promise<ServerCandidate[]> {
    const candidates: ServerCandidate[] = [];

    const bundledPaths = [
      path.join(context.extensionPath, "dist", exeName),
      path.join(context.extensionPath, "server", exeName),
    ];
    for (const serverPath of bundledPaths) {
      candidates.push({ path: serverPath, source: "bundled" });
    }

    const devPaths = [
      path.join(context.extensionPath, "..", "..", "..", "target", "release", exeName),
      path.join(context.extensionPath, "..", "..", "..", "target", "debug", exeName),
      ...getWorkspaceDevPaths(exeName),
    ];
    for (const serverPath of devPaths) {
      candidates.push({ path: serverPath, source: "development" });
    }

    const homeDir = process.env.HOME || process.env.USERPROFILE || "";
    if (homeDir) {
      candidates.push({
        path: path.join(homeDir, ".cargo", "bin", exeName),
        source: "cargo",
      });
    }

    const pathEnv = process.env.PATH || "";
    const pathSeparator = process.platform === "win32" ? ";" : ":";
    const pathDirs = [...pathEnv.split(pathSeparator), ...getImplicitPathDirs()];
    for (const dir of pathDirs) {
      // An empty or relative entry names a directory under the working
      // directory, which can be the opened repository.
      if (path.isAbsolute(dir)) {
        candidates.push({ path: path.join(dir, exeName), source: "path" });
      }
    }

    // Probe every location at once: on a WSL2 remote, PATH carries the Windows
    // directories, and each serial existence check is a 9P round trip.
    const unique = dedupeCandidates(candidates);
    const exists = await existingPaths(unique.map((candidate) => candidate.path));
    return unique.filter((candidate) => exists(candidate.path));
  }

  function dedupeCandidates(candidates: ServerCandidate[]): ServerCandidate[] {
    const seen = new Set<string>();
    const deduped: ServerCandidate[] = [];

    for (const candidate of candidates) {
      const key = path.resolve(candidate.path);
      if (seen.has(key)) continue;

      seen.add(key);
      deduped.push(candidate);
    }

    return deduped;
  }

  async function inspectServerCandidates(
    candidates: ServerCandidate[],
  ): Promise<InspectedServerCandidate[]> {
    return Promise.all(candidates.map(inspectServerCandidate));
  }

  async function inspectServerCandidate(
    candidate: ServerCandidate,
  ): Promise<InspectedServerCandidate> {
    try {
      const invocation = serverInvocation(candidate.path);
      const { stdout } = await execFileAsync(
        invocation.command,
        [...invocation.args, "--version"],
        {
          timeout: 3000,
          maxBuffer: 64 * 1024,
          env: invocation.env,
          windowsHide: true,
        },
      );
      return {
        ...candidate,
        version: parseVizeVersion(stdout),
      };
    } catch (error) {
      return {
        ...candidate,
        versionError: String(error),
      };
    }
  }

  function logSelectedServer(
    candidate: InspectedServerCandidate,
    expectedVersion: string | undefined,
  ): void {
    const version = candidate.version ?? "unknown";
    const expected = expectedVersion ? `, extension ${expectedVersion}` : "";
    state.outputChannel.appendLine(
      `Using ${candidate.source} server: ${candidate.path} (server ${version}${expected})`,
    );

    if (candidate.versionError) {
      state.outputChannel.appendLine(`Could not inspect server version: ${candidate.versionError}`);
    }
    if (candidate.workspaceFallbackReason) {
      state.outputChannel.appendLine(candidate.workspaceFallbackReason);
    }
  }

  function getWorkspaceDevPaths(exeName: string): string[] {
    const folders = (workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
    return workspaceDevServerPaths(folders, exeName, workspace.isTrusted);
  }

  function resolveTrustedServerPath(
    config: ReturnType<typeof workspace.getConfiguration>,
  ): string | undefined {
    return trustedServerPath(config.inspect<string>("serverPath"), workspace.isTrusted);
  }

  function getImplicitPathDirs(): string[] {
    const dirs: string[] = [];
    const homeDir = process.env.HOME || process.env.USERPROFILE || "";
    if (homeDir) {
      dirs.push(path.join(homeDir, ".local", "bin"), path.join(homeDir, ".nix-profile", "bin"));
    }

    if (process.platform !== "win32") {
      dirs.push(
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        "/bin",
        "/nix/var/nix/profiles/default/bin",
        "/run/current-system/sw/bin",
      );
    }

    return dirs;
  }

  async function resolveReleaseServerCandidate(
    context: ExtensionContext,
    exeName: string,
    expectedVersion: string,
    generation: number,
    probe = false,
  ): Promise<InspectedServerCandidate | undefined> {
    const target = getReleaseServerTarget();
    if (!target) {
      state.outputChannel.appendLine(
        `No Vize release binary is available for ${process.platform}/${process.arch}.`,
      );
      return undefined;
    }

    const installDir = path.join(
      context.globalStorageUri.fsPath,
      "servers",
      expectedVersion,
      target.targetName,
    );
    const serverPath = path.join(installDir, exeName);
    const cachedCandidate = await inspectCachedReleaseServer(serverPath, expectedVersion, probe);
    if (generation !== state.configurationSyncGeneration) return undefined;
    if (cachedCandidate) {
      pruneStaleReleaseServers(context, expectedVersion);
      return cachedCandidate;
    }

    const archivePath = path.join(installDir, target.archiveName);
    const downloadUrl = createReleaseDownloadUrl(expectedVersion, target.archiveName);
    const checksumUrl = `${downloadUrl}.sha256`;
    const checksumPath = `${archivePath}.sha256`;

    try {
      updateStatusBar("starting", `Downloading Vize language server ${expectedVersion}`);
      state.outputChannel.appendLine(
        `Downloading Vize language server ${expectedVersion}: ${downloadUrl}`,
      );
      fs.rmSync(installDir, { force: true, recursive: true });
      await fs.promises.mkdir(installDir, { recursive: true });
      if (generation !== state.configurationSyncGeneration) return undefined;
      await downloadFile(downloadUrl, archivePath);
      if (generation !== state.configurationSyncGeneration) return undefined;

      // Verify SHA-256 sidecars before executing downloaded servers.
      // Missing, malformed, or mismatched checksums fail closed. (#969)
      await downloadFile(checksumUrl, checksumPath);
      if (generation !== state.configurationSyncGeneration) return undefined;
      await verifyArchiveChecksum(archivePath, checksumPath);
      if (generation !== state.configurationSyncGeneration) return undefined;

      for (const name of releaseServerExecutables(exeName)) {
        await extractReleaseArchive(archivePath, installDir, name);
        if (generation !== state.configurationSyncGeneration) return undefined;
      }

      const candidate = await inspectServerCandidate({
        path: serverPath,
        source: "release",
      });
      if (candidate.version === expectedVersion) {
        pruneStaleReleaseServers(context, expectedVersion);
        return candidate;
      }

      state.outputChannel.appendLine(
        `Downloaded Vize language server version ${candidate.version ?? "unknown"} does not match extension ${expectedVersion}.`,
      );
    } catch (error) {
      state.outputChannel.appendLine(`Failed to download Vize language server: ${String(error)}`);
    }

    return undefined;
  }

  function pruneStaleReleaseServers(context: ExtensionContext, currentVersion: string): void {
    const serversDir = path.join(context.globalStorageUri.fsPath, "servers");
    void pruneDownloadedServerVersions(serversDir, currentVersion)
      .then(({ removed, failed }) => {
        if (removed.length > 0) {
          state.outputChannel.appendLine(
            `Removed downloaded Vize server caches: ${removed.join(", ")}`,
          );
        }
        for (const failure of failed) {
          state.outputChannel.appendLine(
            `Failed to remove downloaded Vize server cache ${failure.version}: ${failure.error}`,
          );
        }
      })
      .catch((error: unknown) => {
        state.outputChannel.appendLine(
          `Failed to inspect downloaded Vize server caches: ${String(error)}`,
        );
      });
  }

  async function inspectCachedReleaseServer(
    serverPath: string,
    expectedVersion: string,
    probe: boolean,
  ): Promise<InspectedServerCandidate | undefined> {
    if (!fs.existsSync(serverPath)) {
      return undefined;
    }
    if (!probe) {
      // The cache directory is keyed by version. The started server's initialize
      // result confirms it, so activation spawns no separate --version process.
      return {
        path: serverPath,
        source: "release",
        version: expectedVersion,
        versionUnconfirmed: true,
      };
    }

    const candidate = await inspectServerCandidate({
      path: serverPath,
      source: "release",
    });
    if (candidate.version === expectedVersion) {
      return candidate;
    }

    state.outputChannel.appendLine(
      `Cached Vize language server ${candidate.version ?? "unknown"} does not match extension ${expectedVersion}. Refreshing cache.`,
    );
    return undefined;
  }

  function getReleaseServerTarget(): ReleaseServerTarget | undefined {
    if (process.platform === "darwin") {
      if (process.arch === "arm64") {
        return releaseTarget("aarch64-apple-darwin", "tar.gz");
      }
      if (process.arch === "x64") {
        return releaseTarget("x86_64-apple-darwin", "tar.gz");
      }
    }

    if (process.platform === "linux") {
      if (process.arch === "arm64") {
        return releaseTarget("aarch64-unknown-linux-gnu", "tar.gz");
      }
      if (process.arch === "x64") {
        return releaseTarget("x86_64-unknown-linux-gnu", "tar.gz");
      }
    }

    if (process.platform === "win32") {
      if (process.arch === "arm64") {
        return releaseTarget("aarch64-pc-windows-msvc", "zip");
      }
      if (process.arch === "x64") {
        return releaseTarget("x86_64-pc-windows-msvc", "zip");
      }
    }

    return undefined;
  }

  function releaseTarget(targetName: string, extension: "tar.gz" | "zip"): ReleaseServerTarget {
    return {
      archiveName: `vize-${targetName}.${extension}`,
      targetName,
    };
  }

  function createReleaseDownloadUrl(version: string, archiveName: string): string {
    return `https://github.com/ubugeeei-prod/vize/releases/download/v${version}/${archiveName}`;
  }

  /// Verify that `archivePath` matches the declared SHA-256 in `checksumPath`.
  /// Accepts bare hex or GNU sha256sum shape; malformed or mismatched files throw. (#969)
  async function verifyArchiveChecksum(archivePath: string, checksumPath: string): Promise<void> {
    const declared = (await fs.promises.readFile(checksumPath, "utf8"))
      .trim()
      .split(/\s+/)[0]
      ?.toLowerCase();
    if (!declared || !/^[0-9a-f]{64}$/.test(declared)) {
      throw new Error(`malformed SHA-256 checksum file at ${checksumPath}`);
    }
    const hash = crypto.createHash("sha256");
    await new Promise<void>((resolve, reject) => {
      const stream = fs.createReadStream(archivePath);
      stream.on("data", (chunk: string | Buffer) => {
        hash.update(chunk);
      });
      stream.on("end", () => resolve());
      stream.on("error", reject);
    });
    const got = hash.digest("hex");
    if (got !== declared) {
      throw new Error(`SHA-256 mismatch for ${archivePath}: declared ${declared}, computed ${got}`);
    }
    state.outputChannel.appendLine(`Verified ${path.basename(archivePath)} (SHA-256 ${got}).`);
  }
  return { findServerPath };
}
