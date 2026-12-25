import { cliPackageVersion } from "./native-version-guard.js";

/** Packages every Vize release publishes together, at one version. */
const releasePackage = /^(?:vize|oxlint-plugin-vize|@vizejs\/.+)$/u;

/**
 * What `init` and `setup` ask the package manager to install for `name`.
 *
 * A bare name resolves to npm's `latest`, which is an older stable release
 * while a prerelease is out. A prerelease CLI therefore names its own version.
 */
export function installSpec(name: string, cliVersion: unknown = cliPackageVersion()): string {
  return typeof cliVersion === "string" && cliVersion.includes("-") && releasePackage.test(name)
    ? `${name}@${cliVersion}`
    : name;
}
