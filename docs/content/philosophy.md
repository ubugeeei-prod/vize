---
title: Philosophy
---

# Philosophy

> [!WARNING]
> Vize is under active development and is not yet ready for production use. The design principles below describe the project's vision and direction.

Vize is more than a compiler — it is a design statement about how Vue.js tooling should work.

## Why Vize Exists

The JavaScript ecosystem has long relied on JavaScript-based tooling to compile, lint, format, and type-check JavaScript code. This creates a fundamental bottleneck: the tools that process your code are subject to the same runtime limitations as the code they process — garbage collection pauses, single-threaded execution, and dynamic dispatch overhead.

Vize takes a different approach. By rewriting the entire Vue.js toolchain as native code, we eliminate these constraints at the architecture level. The result is not an incremental improvement — it is a categorical shift in what is possible.

## Design Principles

### 1. Unified Toolchain

Traditional Vue.js development requires assembling a constellation of separate tools: a compiler (`@vue/compiler-sfc`), a linter (eslint + eslint-plugin-vue), a formatter (prettier), a type checker (vue-tsc), and a component explorer (Storybook). Each tool has its own parser, its own AST representation, and its own configuration format.

Vize unifies all of these into a single binary. One parser. One AST. One configuration surface. This eliminates redundant parsing passes, reduces configuration complexity, and ensures that all tools share a consistent understanding of your code.

```diagram
@vue/compiler-sfc  +  eslint-plugin-vue  +  prettier  +  vue-tsc  +  Storybook
                              ↓
                            vize
```

### 2. Performance as a Feature

Speed is not a nice-to-have — it is a prerequisite for developer experience. When compilation takes seconds, developers lose flow. When linting takes minutes, developers disable it. When type checking takes too long, developers skip it.

Vize is designed so that every tool runs fast enough to be used interactively:

- **Compilation**: 15,000 SFC files in 498ms (multi-threaded)
- **Formatting**: Near-instant, even on large codebases
- **Linting**: Real-time feedback through the LSP
- **Type checking**: Incremental analysis without V8 overhead

This is achieved through zero-cost abstractions, arena allocation, and native multi-threading with Rayon.

### 3. Drop-in Compatibility

Vize does not ask you to rewrite your code or change your workflow. The Vite plugin is a drop-in replacement for `@vitejs/plugin-vue` on Vue 3 SFCs. Your existing Vue 3 components — `<script setup>` and Options API alike — scoped styles, and HMR all work without modification.

The claim stops where the support does. Vue 2 and 2.7 (`vue.version`) are incubating and opt-in, webpack is not part of the drop-in claim, and plugin-option parity with `@vitejs/plugin-vue` is still incomplete. See [Drop-in Scope](./guide/vite-plugin.md#drop-in-scope) for the exact boundary.

This principle extends to the broader ecosystem. Vize's Vite plugin is compatible with Nuxt, and the LSP integrates with VS Code through standard protocols. Adopting Vize should feel like upgrading your engine, not rebuilding your car.

### 4. Art as Architecture

Vize's product and legacy compiler crates use names from the visual arts — painting, sculpture, and museum curation. Davinci's internal crates use level names. The art names encode a philosophy: **code is a creative medium**, and the tools that shape it should reflect the craft involved.

| Crate        | Art Origin                      | Role                                    |
| ------------ | ------------------------------- | --------------------------------------- |
| **Carton**   | Artist's portfolio case         | Shared utilities — the toolbox          |
| **Relief**   | Sculptural surface projection   | AST — the structured surface of code    |
| **Armature** | Skeleton supporting a sculpture | Parser — the structural framework       |
| **Croquis**  | Quick gestural sketch           | Semantic analysis — capturing essence   |
| **Atelier**  | Artist's workshop               | Compiler — where transformation happens |
| **Vitrine**  | Glass display case              | Bindings — exposing the work            |
| **Canon**    | Standard of ideal proportions   | Type checker — ensuring correctness     |
| **Patina**   | Aged surface indicating quality | Linter — polishing the surface          |
| **Glyph**    | Carved symbol or letterform     | Formatter — shaping the text            |
| **Maestro**  | Master conductor                | LSP — orchestrating the experience      |
| **Musea**    | Plural of museum                | Component gallery — exhibiting the work |
| **Fresco**   | Wall painting technique         | TUI framework — painting the terminal   |

This naming system serves a practical purpose: it makes the crate hierarchy intuitive. When you see `vize_compiler_vdom`, you immediately understand it is a _workshop_ that produces _VDOM output_. When you see `vize_linter`, you know it _polishes_ your code.

#### The Sculpture Analogy

The deepest analogy is between software compilation and sculpture. Consider how a sculptor works:

1. **Armature** — The sculptor begins by constructing an armature: a wire skeleton that defines the basic structure. In Vize, the parser (`vize_parser`) constructs the structural framework (AST) from raw source text.

2. **Relief** — The sculptor builds the surface on top of the armature, creating a _relief_ — a structured surface that projects from a flat plane. In Vize, the AST (`vize_ast`) gives structured, three-dimensional form to what was originally flat text.

3. **Croquis** — Before committing to a final sculpture, the artist makes quick sketches (_croquis_) to understand the subject's essential character. In Vize, semantic analysis (`vize_semantic`) is a quick pass that captures the meaning of code — what variables are bound, what expressions are valid — without committing to a compilation target.

4. **Atelier** — The sculptor moves to the _atelier_ (workshop) to create the final piece. Multiple ateliers may produce different renditions of the same subject. In Vize, the compilation backends (`vize_compiler_vdom`, `vize_compiler_vapor`, `vize_compiler_ssr`) are different workshops that produce different renditions (VDOM, Vapor, SSR) of the same analyzed AST.

5. **Vitrine** — The finished work is placed in a _vitrine_ (glass display case) so others can observe it. In Vize, the bindings (`vize_ffi`) are a transparent layer that lets JavaScript consumers access the compiled output.

6. **Musea** — Finally, the works are exhibited in a _museum_ for appreciation and study. In Vize, the component gallery (`vize_gallery`) is where components are exhibited, explored, and documented.

#### The Quality Crafts Analogy

The remaining crates follow a craftsmanship analogy:

- **Canon** (type checker) — In classical sculpture, the _canon_ was a standard of ideal human proportions. Polykleitos wrote the _Kanon_ defining mathematical ratios for the perfect figure. In Vize, the type checker enforces the "ideal proportions" of your code — types must be correct, props must match, emissions must conform.

- **Patina** (linter) — A _patina_ is the surface finish that develops on aged materials, indicating quality and care. A bronze sculpture with a rich patina has been well-maintained. In Vize, the linter examines the surface of your code, identifying problems that affect its quality.

- **Glyph** (formatter) — A _glyph_ is a carved symbol or letterform — think of the precise, consistent letterforms in a font. Each glyph has exact proportions and spacing. In Vize, the formatter ensures your code has consistent, precise proportions.

- **Maestro** (LSP) — A _maestro_ is the master conductor who orchestrates an ensemble into a unified performance. In Vize, the LSP server orchestrates all language features (completion, diagnostics, formatting, navigation) into a unified editor experience.

- **Fresco** (TUI) — A _fresco_ is a painting technique where pigment is applied to wet plaster, becoming part of the wall itself. In Vize, the TUI framework "paints" interfaces directly onto the terminal surface.

### 5. Vapor-First Thinking

Vue 3.6 introduces Vapor mode — a compilation strategy that generates fine-grained reactive code without the virtual DOM. Vize was designed with Vapor mode as a first-class compilation target from day one.

While `@vue/compiler-sfc` added Vapor support incrementally, Vize's `vize_compiler_vapor` was built alongside `vize_compiler_vdom` from the beginning. This means the shared compilation infrastructure (`vize_atelier_core`) is designed to serve both output modes equally well.

### 6. Developer Sovereignty

Vize is an **independent** toolchain. It is not controlled by the Vue.js core team, and it makes no claim to be the "official" way to build Vue applications. This is intentional.

By remaining independent, Vize can:

- Experiment with compilation strategies without the burden of backwards compatibility
- Move faster than an official project bound by governance processes
- Serve as a proving ground for ideas that may eventually influence the official toolchain
- Provide an alternative for developers who want maximum performance

At the same time, Vize tracks the official Vue.js specification closely. The goal is compatibility, not fragmentation.

### 7. Standing on the Shoulders of Oxidation

Vize does not exist in isolation. It is part of a broader movement to rewrite JavaScript tooling in systems languages — what the community calls "oxidation." Vize embraces and integrates with this ecosystem:

- **OXC** — Vize uses the [Oxidation Compiler](https://oxc.rs/) (oxc) for JavaScript and TypeScript parsing. OXC provides the high-performance JS/TS AST parsing that powers `vize_semantic` (semantic analysis) and `vize_atelier_core` (code generation). Rather than reimplement a JS parser, Vize delegates to OXC's battle-tested implementation.
- **oxlint** — Vize is designed with [oxlint](https://oxc.rs/docs/guide/usage/linter) in mind. While `vize_linter` handles Vue-specific template linting, the broader JavaScript linting story is best served by oxlint's Rust-native rule engine. The two tools are complementary, not competing.
- **Corsa** — Vize's native TypeScript execution layer, built around [`corsa-bind`](https://github.com/ubugeeei/corsa-bind), represents the direction Vize is taking for JavaScript/TypeScript type checking without routing everything through a JavaScript-hosted compiler. `vize_typechecker` uses this stack for native diagnostics while continuing to provide Vue-specific template type analysis.
- **LightningCSS** — Vize uses [LightningCSS](https://lightningcss.dev/) for CSS parsing and transformation within `vize_compiler_sfc`, leveraging its Rust-native CSS processing for scoped styles.

There are still many unsolved challenges in this space — cross-tool AST interop, incremental analysis across language boundaries, and editor integration consistency. Vize aims to be a proving ground for solutions to these problems within the Vue.js ecosystem, contributing to the broader oxidation movement.

### 8. Collaboration with Vite+ and OXC

[Vite+](https://viteplus.dev/) and [OXC](https://oxc.rs) are **framework-agnostic** toolchains — they provide general-purpose JS/TS/CSS bundling, parsing, linting, and formatting capabilities that work across any framework. Vize is **Vue-specific** and is designed to **integrate with** these ecosystem tools rather than compete against them.

Vize directly depends on OXC for JavaScript/TypeScript parsing and LightningCSS for CSS processing within Vue SFCs. The Vize linter (patina) and formatter (glyph) handle Vue-specific concerns (template directives, SFC structure, component conventions) that are outside the scope of framework-agnostic tools. Deeper integration with OXC is planned — for example, delegating `<script>` block linting/formatting to OXC while Vize handles the Vue-specific `<template>` and SFC coordination layers. Vize's Vite plugin (`@vizejs/vite-plugin`) is built on top of Vite and designed to be a drop-in replacement for `@vitejs/plugin-vue` on Vue 3 SFCs, fully embracing the Vite ecosystem.

As the author of Vize, I ([@ubugeeei](https://github.com/ubugeeei)) want to be clear: **I have no adversarial intent toward any of these projects.** I am fully open to collaboration and believe that the best outcomes come from tools that complement each other. If there are changes needed on either side to enable better integration, I am ready to work together to make that happen.

## The Name

**Vize** (_/viːz/_) is derived from three words:

- **Vizier** — a wise counselor or advisor
- **Visor** — something that helps you see clearly
- **Advisor** — a guide that helps you make better decisions

Together, they describe a tool that _sees through your code_ and _advises you wisely_. The pronunciation rhymes with "breeze" — fast, effortless, and refreshing.
