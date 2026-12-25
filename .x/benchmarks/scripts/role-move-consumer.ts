/**
 * Paired source consumers whose base checkout may predate the role-folder move:
 * such a checkout keeps every crate at its recorded path and under its recorded
 * name, so the consumer names the dependency now and points Cargo at the package
 * the checkout actually has.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { recordedCrate, recordedPath } from "../../support/role-move-source.ts";

/** True when `source` is a checkout from before the role-folder move. */
export const predatesRoleMove = (source: string): boolean =>
  existsSync(join(source, "crates/vize_vitrine"));

/** `path`, named as now, where the checkout `source` keeps it. */
export const sourcePath = (source: string, path: string): string =>
  join(source, predatesRoleMove(source) ? recordedPath(path) : path);

/** `crate`, named as now, as the checkout `source` names it. */
export const sourceCrate = (source: string, crate: string): string =>
  predatesRoleMove(source) ? recordedCrate(crate) : crate;

/** A Cargo.toml dependency line on `crate` at `path`, both named as now. */
export const sourceDependency = (source: string, crate: string, path: string): string => {
  const pkg = sourceCrate(source, crate);
  const rename = pkg === crate ? "" : `,package=${JSON.stringify(pkg)}`;
  return `${crate}={path=${JSON.stringify(sourcePath(source, path))}${rename}}`;
};

/**
 * The registry package identities of a consumer lock. Across the role-folder
 * move the workspace crates were renamed and split (the message catalogs moved
 * into the new `vize_i18n`), so only the third-party packages can be
 * required to match; each side's workspace crates are already checked against
 * that side's own source lock.
 */
export const recordedLockIdentity = (
  packages: Array<Record<string, string>>,
  consumer: string,
): string =>
  JSON.stringify(
    packages
      .filter((p) => p.name !== consumer && p.source !== undefined)
      .map((p) => [p.name, p.version, p.source, p.checksum ?? null])
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  );

/**
 * The registry packages of a workspace lock. Across the role-folder move the
 * workspace members were renamed and split, so only the third-party packages
 * can be required to match.
 */
export const thirdPartyLockIdentity = (file: string): string =>
  JSON.stringify(
    readFileSync(file, "utf8")
      .split(/^\[\[package\]\]$/mu)
      .slice(1)
      .map((block) => {
        const body = block.split(/^\[/mu)[0]!;
        return ["name", "version", "source", "checksum"].map(
          (field) => body.match(new RegExp(`^${field} = "([^"\\n]*)"$`, "mu"))?.[1] ?? null,
        );
      })
      .filter(([, , source]) => source !== null)
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  );
