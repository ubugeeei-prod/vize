# Testing Fresco applications

`@vizejs/fresco/testing` mounts components through Fresco's real Vue renderer without loading the
native terminal binding. The same ESM helpers work in Vitest and in plain Node test suites.

```ts filename="semantic-queries.test.ts"
import assert from "node:assert/strict";
import { test } from "node:test";
import { h } from "vue";
import { getByRole, renderTui } from "@vizejs/fresco/testing";

test("finds the save button", () => {
  const rendered = renderTui(() =>
    h("box", { "aria-role": "button", "aria-label": "Save draft" }, [h("text", { text: "Save" })]),
  );

  try {
    assert.equal(getByRole(rendered.root, "button", { name: "Save draft" }).type, "box");
    assert.equal(rendered.lastFrame(), "Save");
  } finally {
    rendered.unmount();
  }
});
```

Each named module is complete. Save the displayed files in an ESM project (`"type": "module"`)
with `@vizejs/fresco` and `vue` installed. On Node 24, run `node --test *.test.ts`.
Suites that already use `tsx` can run `node --import tsx --test`. In Vitest, import `test` from
`vitest`; the Fresco API and assertions remain the same.

## Frames and input

`renderTui` records a plain terminal frame, deterministic screen-reader output, a serializable host
tree, and the exact native protocol nodes for every explicit capture. Its `input` driver covers
keys, printable text, paste, resize, mouse, terminal focus, and IME composition events.

```ts filename="frames-input.test.ts"
import assert from "node:assert/strict";
import { test } from "node:test";
import { h, ref } from "vue";
import { TextInput } from "@vizejs/fresco";
import { renderTui } from "@vizejs/fresco/testing";

test("records controlled input and its projections", async () => {
  const value = ref("");
  const updates: string[] = [];
  const rendered = renderTui(() =>
    h(TextInput, {
      modelValue: value.value,
      focused: true,
      "onUpdate:modelValue": (next: string) => {
        updates.push(next);
        value.value = next;
      },
    }),
  );
  try {
    await rendered.input.text("hello");
    assert.equal(value.value, "hello");
    assert.deepEqual(updates, ["h", "he", "hel", "hell", "hello"]);
    assert.equal(rendered.lastFrame(), "hello");
    const frame = rendered.frameSnapshot();
    assert.equal(frame.protocolNodes[0]?.nodeType, "root");
    const input = frame.protocolNodes.find((node) => node.nodeType === "input");
    assert.equal(input?.value, "hello");
    assert.equal(frame.screenReaderOutput, "hello");
  } finally {
    rendered.unmount();
  }
});
```

`Static` output is retained above later live frames, matching non-interactive and CI rendering.
Always call `unmount()` so component watchers and focus registrations are released.

The docs build typechecks, formats, lints, and runs these exact displayed modules against a freshly
packed package in development and production modes. Their sources, diagnostics, and TAP results
are retained with the prop-default artifact below.

The docs build also checks optional prop defaults through freshly built and packed public
components. It compares source-owned default tags with the resolved Vue props, keeping
omission, explicit `undefined`, `true`, and `false` separate for Boolean inputs. Resolved
prop defaults describe the input value; derived rendering fallbacks, such as a divider's
direction-dependent glyph, are documented separately. The retained
`docs-render-evidence/fresco-public-defaults` artifact includes complete mounted trees
and native protocol projections from Vue development and production consumers.

The [Fresco prop catalog](https://vizejs.dev/fresco-props-metadata.json) exposes the same
enrolled component names, prop types, descriptions, required fields, and default text
for hover and completion tools. Its coverage records the bounded component set and
source hashes; slots, emitted events, and other component contracts remain outside
that catalog.

## Tree and layout inspection

Use [`inspectFrescoTree`](./devtools.md#layout-assertions-without-a-terminal) to join a mounted host
tree with recorded or fixture native layout rectangles. The flat immutable result exposes stable
ids, parent/child ids, depth, props, text, and an optional layout for every node. Unmatched layout ids
are reported explicitly instead of being discarded.

## Semantic queries

Use `getByRole`, `getByText`, `getByDescription`, and `getByTestId` when one result is required. The
matching `queryAllBy*` helpers return every match. Role queries can constrain accessible name,
description, and state, so tests can assert the same semantic contract exposed to assistive
technology instead of depending on renderer internals.
