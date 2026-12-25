# Davinci

The infrastructure that all Vize tools will share. Davinci is its codename.

> [!CAUTION]
> **Please do not depend on these crates yet.** They are the base of Vize v2. Their
> names, types and output change without notice, in any release. The Vize v1
> stability promise does not cover them.

## The idea

Davinci describes a Vue file in levels, from the text the author wrote to the
decisions about the output. A tool works on the level that fits its task: a
formatter stays close to the text, a compiler goes down to the output. No tool has
to parse the file again.

| Folder      | Crate                   | What it holds                                          |
| ----------- | ----------------------- | ------------------------------------------------------ |
| `l1/`       | `vize_ir_l1`            | The template as the author wrote it, with nothing lost |
| `l1_to_l2/` | `vize_ir_l1_to_l2`      | The step from L1 to L2                                 |
| `l2/`       | `vize_ir_l2`            | The meaning of the template, the same for every syntax |
| `l2_to_l3/` | `vize_ir_l2_to_l3`      | The step from L2 to L3                                 |
| `l3/`       | `vize_ir_l3`            | What depends on what, and when it runs                 |
| `emitter/`  | `vize_compiler_emitter` | Writes the output text                                 |

The shared storage and source types below L1 live in
[`shared/lib`](../shared/lib).

## Rules for contributors

- Tools may depend on `next/`. A crate in `next/` or `shared/lib` must not depend
  on a tool, except in its tests. GitHub Actions checks this, also for optional and
  platform-specific dependencies.
- The [design documents](../docs/next/README.md) hold the plan and the decisions,
  among them the [level restructure](../docs/next/decisions/2026-09-27-level-restructure.md)
  and the [directory boundary](../docs/next/decisions/2026-09-30-davinci-directory.md).
