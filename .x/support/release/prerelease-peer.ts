/**
 * npm ranges leave out prereleases of another version: `>=0.474.0` rejects
 * `1.0.0-alpha.1`. A package published as a prerelease must accept the other
 * packages of its own release, or npm refuses to install the two together.
 */
export function admitPrereleasePeer(range: string, version: string | undefined): string {
  if (version === undefined || !version.includes("-") || !/^>=\d+\.\d+\.\d+$/.test(range))
    return range;
  return `${range} || >=${version}`;
}
