# @vizejs/plugin-sdk

Author synchronous rules, fact providers, native template transforms and compiled
output hooks. Install `@vizejs/native` **0.474.0 or newer** to execute plugins.
The optional native peer lets this package install independently for authoring;
its helpers alone do not compile or lint Vue files. Node 22 or newer is required.

Each code block below is a complete TypeScript module that CI typechecks and runs
on the real host. For the frozen API, see the [v1 guide](./v1.md).

## Experimental plugin API v2

> [!WARNING]
> API v2 is incubating ([#13074](https://github.com/ubugeeei-prod/vize/issues/13074)).
> Its manifest, plan and capability schemas may change between releases. API v1
> is frozen and unaffected.

`@vizejs/plugin-sdk/v2` defines one plugin for every Vize product. A factory
call runs `setup` once and records contributions; it never receives source files.

### Lint rules

A rule is plain data plus handlers. Its visitor keys are its record selection
and its fact tokens are its fact demands, so the host plans, caches and admits a
rule without running it. This port of `@intlify/vue-i18n/no-missing-keys`
reports each missing key on the call that names it:

```ts
import { defineRule, defineVizePlugin } from "@vizejs/plugin-sdk/v2";

/** The literal key of `t('…')` or `$t('…')`. */
const keyOf = (expression: string) => /^\$?t\(\s*(['"])([^'"]+)\1\s*[,)]/.exec(expression)?.[2];

export const noMissingKeys = defineRule({
  id: "no-missing-keys",
  docs: "Disallow translation keys that no locale defines.",
  defaultLevel: "error",
  messages: { missing: "'{key}' does not exist in localization messages." },
  options: { keys: [] as readonly string[] },
  visit: {
    ui: {
      interpolation(node, ctx) {
        for (const part of node.parts) {
          const key = part.dynamic ? keyOf(part.value) : undefined;
          if (key && !ctx.options.keys.includes(key))
            ctx.report({ node: part, messageId: "missing", data: { key } });
        }
      },
      bind(node, ctx) {
        const key = node.value && keyOf(node.value);
        if (key && !ctx.options.keys.includes(key))
          ctx.report({ node, range: [0, node.value!.length], messageId: "missing", data: { key } });
      },
    },
    vue: {
      directive(node, ctx) {
        const key = node.name === "t" ? /^'([^']+)'$/.exec(node.value ?? "")?.[1] : undefined;
        if (key && !ctx.options.keys.includes(key))
          ctx.report({ node, messageId: "missing", data: { key } });
      },
    },
  },
});

export const i18n = defineVizePlugin<{ keys: string[] }>({
  apiVersion: 2,
  stability: "experimental",
  name: "@intlify/vize",
  version: "0.1.0",
  setup(api, options) {
    api.lint.rule(noMissingKeys, { keys: options.keys });
  },
});
```

Everything a rule names is typed and checked:

- **Records.** Each handler receives the exact record type of its kind:
  `ui.element` has a required `name` and `attrs`, `ui.bind` an optional `name`
  and `value`, `vue.directive` a required `name`. Visitor keys are camelCase
  (`ui.slotContent`, `vue.cssBind`); an unknown key does not compile and plain
  JavaScript refuses it at `defineRule`. The kinds and fields are generated from
  the host's record schema (`v2-records.d.ts`), so the types cannot drift.
- **Messages.** `messageId` is one of the declared IDs. A template's `{name}`
  placeholders make `data` required with exactly those names; a message without
  placeholders takes no `data`. The host refuses the same mistakes from plain
  JavaScript.
- **Facts.** Demand a native fact table with a token, such as
  `facts: { initializers: facts.bindingInitializers }`, and read it as
  `ctx.facts.initializers`. Undeclared tables do not exist on `ctx.facts` and
  never cross the boundary. Each table is built once per document, when first read.
- **Options.** `options` declares the defaults and, by inference, the options
  type. `api.lint.rule(rule, options)` overrides them key by key; the result is
  canonical plan data shown by `vize plugin inspect` and part of every cache key.
- **Fixes.** `fix` needs `fixable: "safe"` or `"unsafe"`. Only `"safe"` fixes are
  applied by `vize lint --fix`; the language server offers every fix as a code
  action.

### Report targets and fixes

The host owns every range; a report names what it covers:

| Target                          | Covers                                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `{ node }`                      | the record's authored span                                                                                   |
| `{ node: part }`                | one part of `node.parts`: a mustache's trimmed expression or the static text between them                    |
| `{ node, attribute: "class" }`  | one static attribute of an element, component or slot                                                        |
| `{ node, range: [start, end] }` | part of `node.value` or `part.value`, in JavaScript string indices; only when the value is the authored text |

`fix: "text"` replaces the report's target. `fix: [{ node, text }, …]` applies
several edits atomically; each edit takes any target above and edits must not
overlap. `severity: "warn"` lowers one report of a rule configured as `"error"`;
a report never raises its configured level.

An interpolation record covers a whole run such as `{{ a }} and {{ b }}`. Its
`value` is a single mustache's expression, or the normalized source of the run;
read `node.parts` instead of parsing it. Static text in a run has no separate
`ui.text` record.

### Traversal and the batch layer

Handlers run in page order, once per record, with no per-node crossing: each
document reaches a rule as one batch.

- `{ enter, exit }` runs `exit` after the record's descendants.
- `ctx.skip()` in `enter` skips the record's descendants; `ctx.stop()` ends the walk.
- `true` selects a kind without a handler, for `ctx.ancestors(node, records.ui.for)`
  (nearest first, narrowed to the kind) or for `run`.
- `run(ctx)` is called once per document after the walk with every visited
  record in `ctx.nodes`. A rule whose visitor only selects kinds with `true` is
  the explicit batch layer: the same static selection, facts and reports, with
  traversal in your own hands. `records.ui.bind.is(node)` narrows a record.

```ts
import { defineRule, records } from "@vizejs/plugin-sdk/v2";

export const oneRootList = defineRule({
  id: "one-root-list",
  messages: { nested: "Avoid nested v-for inside {source}." },
  visit: { ui: { for: true } },
  run(ctx) {
    for (const loop of ctx.nodes) {
      const [outer] = ctx.ancestors(loop, records.ui.for);
      if (outer) ctx.report({ node: loop, messageId: "nested", data: { source: outer.value } });
    }
  },
});
```

### Composition

Rules and fragments are values. A fragment carries its own messages, facts,
option defaults and handlers; `use` merges them into a rule, whose handlers then
see every merged message and fact. Fragment handlers run first, in `use` order.
Conflicting declarations fail at `defineRule`.

```ts
import { defineFragment, defineRule } from "@vizejs/plugin-sdk/v2";

export const noInlineStyle = defineFragment({
  messages: { style: "Move the inline style of <{tag}> into a class." },
  visit: {
    ui: {
      element(node, ctx) {
        if (node.attrs.some(([name]) => name === "style"))
          ctx.report({ node, attribute: "style", messageId: "style", data: { tag: node.name } });
      },
    },
  },
});

export const templateHygiene = defineRule({
  id: "template-hygiene",
  messages: { empty: "Remove the empty comment." },
  use: [noInlineStyle],
  visit: {
    ui: {
      comment(node, ctx) {
        if (node.value.trim() === "") ctx.report({ node, messageId: "empty" });
      },
    },
  },
});
```

`ContextOf<typeof rule>` names a rule's context type for shared helpers.

### Testing rules

`@vizejs/plugin-sdk/testing` runs rules through the pipeline `vize lint`
runs: the native host lowers each document to the same records, plans and
admits the rule, the host's own lint runtime runs it in your process, and
reports map back to authored ranges. It needs `@vizejs/native`, works with any
test runner, and touches no files.

```ts
import { test } from "node:test";
import { defineRule } from "@vizejs/plugin-sdk/v2";
import { testRule } from "@vizejs/plugin-sdk/testing";

const noTodo = defineRule({
  id: "no-todo",
  fixable: "safe",
  messages: { todo: "Resolve the TODO in <{tag}>." },
  visit: {
    ui: {
      element(node, ctx) {
        if (node.attrs.some(([name]) => name === "todo"))
          ctx.report({
            node,
            attribute: "todo",
            messageId: "todo",
            data: { tag: node.name },
            fix: "",
          });
      },
    },
  },
});

for (const { name, run } of testRule(noTodo, {
  valid: ["<template><p>done</p></template>"],
  invalid: [
    {
      code: "<template><p «todo»>x</p></template>",
      errors: [{ messageId: "todo", data: { tag: "p" } }],
      output: "<template><p >x</p></template>",
    },
  ],
}))
  test(name, run);
```

- `«…»` marks where each expected report lands, in order; `line`, `column`,
  `endLine` and `endColumn` (1-based, UTF-16 columns) are the explicit form.
- `errors` name declared messages with exactly their placeholder data, so a
  wrong `messageId` or missing `data` does not compile.
- A case whose reports carry fixes must state `output` (or `null`); results
  are exact, never snapshots. `formatResults` renders stable text for
  snapshot tools when you want one.
- `refused` cases expect a `[plugin/<code>]` refusal, such as `report-invalid`.
- Cases with the same options lint in one batch: one native request and one
  runtime call. `lintRule` and `lintDocuments` return the raw diagnostics.
- `runRecords(rule, [record(records.ui.element, { name: "p", attrs: [] }, …)])`
  runs handlers and fragments on built records, with typed fields and facts,
  through the same runtime without lowering a template.

### Plans

The entry carries lowered, plain-data manifest and its callbacks. The Vize host,
not this package, validates the manifest and resolves `vue.plugins` into one
canonical immutable plan: capabilities and their schema versions, the stable
`before`/`after` order, exclusive ownership claims, backend, supported outputs
and runtimes, permissions and cache inputs. Unknown required capabilities,
unsupported schemas, cycles, owner conflicts, missing callbacks, non-canonical
options (only JSON with safe integers), unavailable backends and stale plans all
fail closed with a `[plugin/<code>]` error. Only the `js` backend exists during
incubation; `native` and `wasm` refuse instead of falling back.

`api.sfc.block` and `api.vue.directive` are declared, not yet usable: every
product refuses a plan that contains one until every product consuming it
implements it. Lint and the language server already check directive modifiers,
and `vize build` compiles their defaults into VDOM, SSR and Vapor output. v1
`definePlugin` rule plugins may also appear in `vue.plugins`; the host records
them through an adapter and executes the original plugin unchanged.
