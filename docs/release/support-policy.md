# Support Policy

This page is the canonical answer to "for how long, and under what conditions, will Vize keep
something working?" It complements the broader [stability tiers](../content/stability.md) and the
[production-readiness checklist](./production-readiness.md). When this page disagrees with marketing
copy or a blog post, this page wins.

The [v2 adapter admission matrix](./v2-adapter-admission.md) names the owners,
executable host matrices, application evidence, and current maturity of expanded
adapter claims. Package maturity continues to determine this policy's scope.

## Scope of this policy

This policy applies to all surfaces in the `alpha-supported` and `compatibility-preview` tiers as
listed on the stability page. `experimental` and `incubating` surfaces are explicitly out of scope:
they may change or disappear in any release.

In-scope surfaces:

- **CLI**: `vize` binary, its subcommands, and their documented flags.
- **Config**: `vize.config.*` keys and their value shapes.
- **Public Rust crates**: items reachable through the `pub` API of a published crate in the
  `alpha-supported` or `compatibility-preview` tier.
- **Cargo features**: feature names in published `alpha-supported` or
  `compatibility-preview` Rust crate manifests.
- **Public npm packages**: items in each package's exported entrypoints.
- **Patina lint rules**: rule names, default severities, and message ids.
- **Type-checker diagnostics**: error codes listed in the docs.

## Vue and TypeScript versions

There is no plan to end support for any version of Vue or TypeScript.

- **TypeScript below 7.1** stays supported through `vize check`. With TypeScript 7.1 or newer the
  content mapper is the recommended way to type-check; `vize check` is not deprecated.
- **Vue below 3** stays supported. A project selects its line with `vue.version`.
  [Vue version modes](./vue-version-modes.md) records what each product does with each line.

Support means that reports about these versions are accepted and fixed. It does not mean that every
tool already covers every old version; the linked page names the gaps.

## SemVer mapping

While Vize is in `0.x` alpha:

| Change                                                         | Treated as     |
| -------------------------------------------------------------- | -------------- |
| Remove or rename a CLI subcommand, flag, or env var            | Breaking       |
| Remove or rename a config key                                  | Breaking       |
| Tighten a config value's accepted shape                        | Breaking       |
| Remove a `pub` item from an alpha/preview published Rust crate | Breaking       |
| Remove or rename a published alpha/preview Cargo feature       | Breaking       |
| Remove or rename an export from a published npm package        | Breaking       |
| Promote a Patina rule from `warn` to `error` by default        | Breaking       |
| Demote a Patina rule from `error` to `warn` by default         | Non-breaking   |
| Add a new diagnostic code                                      | Non-breaking   |
| Change a diagnostic message string (code unchanged)            | Non-breaking   |
| Change template parser output for previously rejected programs | Non-breaking   |
| Change template parser output for previously accepted programs | Breaking       |
| Change formatter output for the same input                     | Documented[^1] |
| Change generated `virtualTs` shape for type-checking           | Documented[^1] |

[^1]:
    Documented in release notes; not a breaking change for SemVer purposes but adopters should
    treat formatter and `virtualTs` drift as a review-time signal.

Once Vize reaches v1 stable, the same table applies with `0.x` replaced by SemVer-major rules.

## Deprecation windows

Vize keeps deprecated surfaces working for a minimum window before removal:

| Surface                       | Minimum deprecation window before removal |
| ----------------------------- | ----------------------------------------- |
| Alpha/preview Rust crate item | One minor release with a `#[deprecated]`  |
| Published Cargo feature       | One minor release with a manifest alias   |
| npm package entrypoint        | One minor release with a console warning  |
| CLI flag or subcommand        | One minor release with a stderr warning   |
| Config key                    | One minor release with a stderr warning   |
| Patina rule (name)            | One minor release with a stderr warning   |
| Diagnostic code (id)          | One minor release with a release note     |

A "minor release" means one published version with `minor` or higher SemVer bump; weekly patches
do not count. When two deprecations are linked, both removal points must satisfy this window.
Announce Cargo feature aliases in the release notes when they are introduced.

Every removal must appear in the release notes for the version that performs it, with a one-line
"removed since X.Y" entry that includes a link to the migration guidance.

## Emergency breaking changes

A breaking change may bypass the deprecation window only when **all** of:

- It is required to address a security vulnerability that has no non-breaking remediation, **or**
  required to fix data loss in a published surface.
- The release notes for the emergency release call out the breakage explicitly.
- A migration note is published in the same release.

Emergency breakage is rare. Most breakage should be addressed by a forward-compatible patch and a
proper deprecation window for the long-term fix.

## Release line support

Vize publishes a single supported release line at a time:

- The **current minor** receives fixes, security backports, and accepted feature work.
- The **previous minor** receives security backports for the duration of one calendar month after
  the next minor ships, then is end-of-life.
- Older minors are end-of-life and do not receive backports of any kind.

Once Vize reaches v1 stable, this policy will be revisited to declare whether Vize will run an LTS
program. Until then, **Vize does not commit to an LTS release line**.

## Release channels and dependency ranges

Every published artifact belongs to one release channel (v1 alpha, early development or v2
preview), one product and one owner. The registry is
`.x/support/release/product-channels.ts`, and the stability page renders its channel table
from it. All channels still release under one version number, but no channel's version implies
another channel's maturity.

Dependencies between Vize npm packages follow `.x/support/release/channel-dependencies.ts`:

- A hard dependency (`dependencies` or `optionalDependencies`) stays in the package's own channel
  or points at v1 alpha, so a v1 alpha install never pulls in an early or preview product.
- A hard dependency uses `workspace:*`, which the release stamps to the exact published version.
  Native platform binaries use the `native-binaries` catalog.
- A peer dependency uses an open `>=` lower bound. Within one channel it may use `workspace:*`
  instead.
- Any exception requires a reason in the same file. A new edge that breaks the rules fails `tests/tooling/product-channels.test.ts`, and so does an exception
  that no longer matches a manifest.

## Security backports

Security advisories are handled through `SECURITY.md`. Once a fix lands on the current minor, the
release captain decides whether to backport to the previous minor based on severity and effort. The
decision is recorded in the security advisory.

## How this policy changes

Changes to this policy ship as a regular pull request and follow the same review process as code
changes. A change that tightens guarantees may apply retroactively; a change that loosens
guarantees must be announced in release notes for the next minor before taking effect.
