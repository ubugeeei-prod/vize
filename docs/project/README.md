# Project files

Repository-wide policy lives here unless a hosting platform requires a fixed
location. GitHub community files are in `.github/`; upstream-derived source is
in `.x/upstream/`; executable repository tooling is in `.x/`.

The root is reserved for entry points and files discovered there by Cargo,
Node, pnpm, Nix, Vite, or repository services. Project-specific policy should
not add another root file.

- [`redundancy.md`](./redundancy.md) records the continuity and engineering
  principles used when maintainers cannot supply implicit context.
- [`source-style.md`](./source-style.md) is the house source style for every
  first-party language, with the evidence each kind of style change must carry.
- [`sre.md`](./sre.md) covers CI health, runner-time measurement, security audits,
  and the operational improvement record.
- [`lib/README.md`](./lib/README.md) describes the source distribution workflow,
  directory layout, feature list, and verification requirements for `vize lib`.
- [`.github/CONTRIBUTING.md`](../../.github/CONTRIBUTING.md) describes the
  contribution and verification workflow.
- [`.github/GOVERNANCE.md`](../../.github/GOVERNANCE.md) and
  [`.github/SUPPORT.md`](../../.github/SUPPORT.md) describe project decisions
  and support channels.
- [`.x/upstream/README.md`](../../.x/upstream/README.md) distinguishes pristine
  checkouts from maintained forks.
