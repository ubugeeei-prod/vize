/**
 * The VS Code Marketplace takes only `major.minor.patch`, so an extension
 * package cannot carry `1.0.0-alpha.1`. A 1.0 prerelease ships as `0.1000.1`:
 * above every 0.x release and below 1.0.0, with alpha, beta and rc in order.
 * VS Code always updates to the highest version, so the order is the contract.
 */
const CHANNEL_MINORS: Readonly<Record<string, number>> = { alpha: 1000, beta: 1001, rc: 1002 };

const stableVersion = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const majorPrerelease = /^([1-9]\d*)\.0\.0-(alpha|beta|rc)\.(0|[1-9]\d*)$/;

/** The plain numeric version an editor extension package carries for a release version. */
export function extensionVersion(releaseVersion: string): string {
  if (stableVersion.test(releaseVersion)) return releaseVersion;
  const match = majorPrerelease.exec(releaseVersion);
  if (match === null) {
    throw new Error(
      `${releaseVersion} has no editor extension version: use a stable version or x.0.0-alpha.N, -beta.N or -rc.N`,
    );
  }
  return `${Number(match[1]) - 1}.${CHANNEL_MINORS[match[2]]}.${match[3]}`;
}

/** The two version fields of an editor extension manifest. */
export interface ExtensionManifestVersions {
  readonly version?: unknown;
  readonly releaseVersion?: unknown;
}

/** The Vize release an extension manifest belongs to; its `version` when the two agree. */
export function extensionReleaseVersion(manifest: ExtensionManifestVersions): string {
  const release = manifest.releaseVersion ?? manifest.version;
  if (typeof release !== "string" || extensionVersion(release) !== manifest.version) {
    throw new Error(
      `extension version ${String(manifest.version)} does not belong to release ${String(release)}`,
    );
  }
  return release;
}
