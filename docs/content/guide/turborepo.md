---
title: Turborepo
---

# Turborepo

Vize runs well under [Turborepo](https://turborepo.dev): `vize check`, `vize lint`, and
`vize fmt --check` are deterministic for a given set of sources, settings, and environment, so
Turbo can cache them per package and skip packages that did not change. `vize init` writes the
task entries for you.

## Setting It Up With `vize init`

Run `vize init` in each Vue package of the monorepo. When it finds a `turbo.json` at or above the
package (up to the workspace root), the Turborepo feature is selected automatically and the Vize
tasks are merged into the **root** `turbo.json`:

```bash
cd packages/web
vpx vize init
```

```console
[vize init] detected in /repo/packages/web:
  ...
  workspace:       package in ../..
  turborepo:       ../../turbo.json
[vize init] plan:
  ...
  turbo     configured adds transit, vize:check, vize:lint, vize:fmt, vize:fmt:fix to ../../turbo.json
```

- Existing tasks are never rewritten. If `turbo.json` already defines `vize:check`, that entry
  keeps its exact text and only the missing tasks are added; a second run reports `unchanged`.
- Comments and formatting in `turbo.json` and `turbo.jsonc` are preserved: entries are inserted,
  the file is not re-serialized.
- A Turborepo 1.x config (`pipeline` instead of `tasks`) is reported as not configured, with the
  snippet to paste after running `npx @turbo/codemod migrate`.
- `--no-turbo` skips the step. Without a `turbo.json`, the feature is off by default and `--turbo`
  creates one at the workspace root.

Running `vize init` at the workspace root itself, where there is no Vue app, configures only the
shared pieces (the Turborepo tasks, `.gitignore`, and the editor recommendation) and tells you to
run it in each Vue package. The root is never configured as an app.

## The Generated Tasks

For a new `turbo.json`, `vize init` writes:

```json
{
  "$schema": "https://turborepo.dev/schema.json",
  "tasks": {
    "transit": {
      "dependsOn": ["^transit"],
      "inputs": ["$TURBO_DEFAULT$", "!.vize/**"]
    },
    "vize:check": {
      "dependsOn": ["transit"],
      "inputs": ["$TURBO_DEFAULT$", "!.vize/**", "$TURBO_ROOT$/tsconfig*.json"],
      "outputs": [],
      "env": [
        "CORSA_PATH",
        "CORSA_EXECUTABLE",
        "TSGO_PATH",
        "TSGO_EXECUTABLE",
        "TSRS_PATH",
        "TSRS_EXECUTABLE",
        "VIZE_CHECKERS",
        "VIZE_CHECK_SHARE_DECLARATIONS",
        "VIZE_RUNTIME_NODE_MODULES",
        "VIZE_VUE_PACKAGE",
        "VIZE_VUE_NAMESPACE_PACKAGE",
        "VIZE_VUE_RUNTIME_DOM_PACKAGE",
        "VIZE_VITE_PACKAGE",
        "NODE_PATH",
        "NAPI_RS_FORCE_WASI",
        "NAPI_RS_NATIVE_LIBRARY_PATH",
        "VIZE_ALLOW_NATIVE_VERSION_MISMATCH"
      ],
      "passThroughEnv": [
        "VIZE_CANON_CACHE_ROOT",
        "XDG_CACHE_HOME",
        "VIZE_CONFIG_CACHE",
        "RAYON_NUM_THREADS",
        "GOGC",
        "GOMEMLIMIT",
        "VIZE_SILENCE_CORSA_FALLBACK"
      ]
    },
    "vize:lint": {
      "dependsOn": ["transit"],
      "inputs": ["$TURBO_DEFAULT$", "!.vize/**", "$TURBO_ROOT$/tsconfig*.json"],
      "outputs": [],
      "env": [
        "CORSA_PATH",
        "CORSA_EXECUTABLE",
        "TSGO_PATH",
        "TSGO_EXECUTABLE",
        "TSRS_PATH",
        "TSRS_EXECUTABLE",
        "VIZE_CHECKERS",
        "VIZE_RUNTIME_NODE_MODULES",
        "VIZE_VUE_PACKAGE",
        "VIZE_VUE_NAMESPACE_PACKAGE",
        "VIZE_VUE_RUNTIME_DOM_PACKAGE",
        "VIZE_VITE_PACKAGE",
        "NODE_PATH",
        "NAPI_RS_FORCE_WASI",
        "NAPI_RS_NATIVE_LIBRARY_PATH",
        "VIZE_ALLOW_NATIVE_VERSION_MISMATCH"
      ],
      "passThroughEnv": [
        "VIZE_CANON_CACHE_ROOT",
        "XDG_CACHE_HOME",
        "VIZE_CONFIG_CACHE",
        "RAYON_NUM_THREADS",
        "GOGC",
        "GOMEMLIMIT",
        "VIZE_SILENCE_CORSA_FALLBACK"
      ]
    },
    "vize:fmt": {
      "inputs": ["$TURBO_DEFAULT$", "!.vize/**"],
      "outputs": [],
      "env": [
        "NODE_PATH",
        "NAPI_RS_FORCE_WASI",
        "NAPI_RS_NATIVE_LIBRARY_PATH",
        "VIZE_ALLOW_NATIVE_VERSION_MISMATCH"
      ],
      "passThroughEnv": ["XDG_CACHE_HOME", "VIZE_CONFIG_CACHE", "RAYON_NUM_THREADS"]
    },
    "vize:fmt:fix": {
      "cache": false
    }
  }
}
```

The task names match the package scripts `vize init` adds (`vize:check`, `vize:lint`,
`vize:fmt`, `vize:fmt:fix`). A package without one of those scripts is simply skipped by Turbo.

`vize:fmt` is cached because the default script is `vize fmt --check`, which only reads files. If
the package's `vize:fmt` script writes files instead, `init` writes `"cache": false` for it, like
`vize:fmt:fix`: replaying a cached write would skip the formatting.

`$TURBO_ROOT$/tsconfig*.json` makes a change to a shared `tsconfig.base.json` at the workspace root
invalidate every package that extends it. `$TURBO_ROOT$` needs Turborepo 2.5 or later; when the
workspace pins an older `turbo`, `init` leaves that input out.

## Why The Transit Node

`vize check` and type-aware `vize lint` read the sources of workspace dependencies: a component
imported from `packages/ui` is type-checked through its real definition. Turbo's default inputs only
cover a package's own files, so without help an edit in `packages/ui` would leave `packages/web`'s
cached result in place, which is wrong.

`dependsOn: ["^vize:check"]` would fix the hash but serialize the packages, even though the checks
do not need each other's results. The `transit` task, which no package defines as a script, fixes
the hash without the ordering: Turbo hashes each dependency's sources into `transit`, and every
`vize:check` depends on its own package's `transit`. This is the pattern Turborepo documents for
type checking and linting under
[dependent tasks that can be run in parallel](https://turborepo.dev/docs/crafting-your-repository/configuring-tasks).

The `transit` inputs skip `.vize/` too, so a Vize run in a dependency does not invalidate the
packages above it.

## What Is Never A Turbo Output

Every cached Vize task declares `outputs: []`; Turbo caches the logs, which is what replays the
diagnostics. Do **not** add these as outputs:

| Path                 | Why                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------- |
| `.vize/`             | Type-aware lint and check session state, keyed to the machine and checkout it was made in |
| `node_modules/.vize` | Config, overlay, and compiler caches that record absolute paths and file times            |

Restoring either on another machine or checkout produces stale results. `.vize/` is also excluded
from the task inputs, and `vize init` adds `.vize/` to the nearest `.gitignore` (creating one in
the package when none exists) so it never perturbs Turbo's default input hash or a review.

The Vize file walkers skip `.turbo/` and `.vize/` directories during discovery, so Turbo's own logs
are never formatted, linted, or type-checked. Naming such a directory explicitly still selects it.

## Environment Variables

Turborepo 2.x runs tasks in strict environment mode: only the variables a task declares reach it.
The variables below change what Vize reports, so they are part of the task hash (`env`):

<!-- turbo-env:hashed:start -->

| Variable                             | Tasks                                 | Why                                                  |
| ------------------------------------ | ------------------------------------- | ---------------------------------------------------- |
| `CORSA_PATH`                         | `vize:check`, `vize:lint`             | selects the native TypeScript checker                |
| `CORSA_EXECUTABLE`                   | `vize:check`, `vize:lint`             | selects the native TypeScript checker                |
| `TSGO_PATH`                          | `vize:check`, `vize:lint`             | selects the native TypeScript checker                |
| `TSGO_EXECUTABLE`                    | `vize:check`, `vize:lint`             | selects the native TypeScript checker                |
| `TSRS_PATH`                          | `vize:check`, `vize:lint`             | selects the tsrs checker                             |
| `TSRS_EXECUTABLE`                    | `vize:check`, `vize:lint`             | selects the tsrs checker                             |
| `VIZE_CHECKERS`                      | `vize:check`, `vize:lint`             | chooses which checkers run                           |
| `VIZE_CHECK_SHARE_DECLARATIONS`      | `vize:check`                          | changes how declarations are shared between programs |
| `VIZE_RUNTIME_NODE_MODULES`          | `vize:check`, `vize:lint`             | where Vue and Vite runtime types resolve from        |
| `VIZE_VUE_PACKAGE`                   | `vize:check`, `vize:lint`             | Vue package used for runtime types                   |
| `VIZE_VUE_NAMESPACE_PACKAGE`         | `vize:check`, `vize:lint`             | Vue namespace package used for runtime types         |
| `VIZE_VUE_RUNTIME_DOM_PACKAGE`       | `vize:check`, `vize:lint`             | runtime-dom package used for runtime types           |
| `VIZE_VITE_PACKAGE`                  | `vize:check`, `vize:lint`             | Vite package used for runtime types                  |
| `NODE_PATH`                          | `vize:check`, `vize:lint`, `vize:fmt` | module resolution for Vite config evaluation         |
| `NAPI_RS_FORCE_WASI`                 | `vize:check`, `vize:lint`, `vize:fmt` | runs the WASI build instead of native                |
| `NAPI_RS_NATIVE_LIBRARY_PATH`        | `vize:check`, `vize:lint`, `vize:fmt` | loads a specific native binding                      |
| `VIZE_ALLOW_NATIVE_VERSION_MISMATCH` | `vize:check`, `vize:lint`, `vize:fmt` | accepts a native binding from another release        |

<!-- turbo-env:hashed:end -->

These are read but never change results, so they are passed through without keying the cache
(`passThroughEnv`):

<!-- turbo-env:pass-through:start -->

| Variable                      | Tasks                                 | Why                                      |
| ----------------------------- | ------------------------------------- | ---------------------------------------- |
| `VIZE_CANON_CACHE_ROOT`       | `vize:check`, `vize:lint`             | checker cache location                   |
| `XDG_CACHE_HOME`              | `vize:check`, `vize:lint`, `vize:fmt` | cache location                           |
| `VIZE_CONFIG_CACHE`           | `vize:check`, `vize:lint`, `vize:fmt` | `0` disables the config cache            |
| `RAYON_NUM_THREADS`           | `vize:check`, `vize:lint`, `vize:fmt` | worker thread count                      |
| `GOGC`                        | `vize:check`, `vize:lint`             | native checker garbage collection tuning |
| `GOMEMLIMIT`                  | `vize:check`, `vize:lint`             | native checker memory limit              |
| `VIZE_SILENCE_CORSA_FALLBACK` | `vize:check`, `vize:lint`             | silences the checker fallback notice     |

<!-- turbo-env:pass-through:end -->

Variables Turbo always passes to tasks, such as `PATH`, `HOME`, `TMPDIR`, `LOCALAPPDATA`,
`NODE_OPTIONS`, `NO_COLOR`, and `FORCE_COLOR`, are not repeated.

## Running

```bash
# Every package, in parallel, from the cache where nothing changed
turbo run vize:check vize:lint

# One package and the packages it depends on
turbo run vize:check --filter=web...

# Only packages affected by the current branch
turbo run vize:check --affected
```

A second run with no changes replays every task from the cache (`FULL TURBO`). Editing a component
in a dependency re-runs the check in the packages that import it; editing anything under `.vize/`
re-runs nothing.

## Next Steps

- [Project Setup](./init.md) for everything else `vize init` configures
- [Type Checking](./type-checking.md) for what `vize check` reads
- [Everyday Workflows](./workflows.md) for local and CI commands
