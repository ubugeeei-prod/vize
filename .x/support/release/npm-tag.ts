/** Derives the release channel from a package version. Editors use it to mark prereleases. */
export function releaseChannel(version: string): string {
  if (version.includes("-alpha")) return "alpha";
  if (version.includes("-beta")) return "beta";
  if (version.includes("-rc")) return "rc";
  return "latest";
}

/**
 * The npm dist-tag a version is published under. Until 1.0.0 is out, its
 * prereleases are the recommended release, so they take `latest` themselves.
 */
export function npmTagForVersion(version: string): string {
  return version.startsWith("1.0.0-") ? "latest" : releaseChannel(version);
}
