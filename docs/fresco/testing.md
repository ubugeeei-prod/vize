# Testing Fresco applications

`@vizejs/fresco/testing` mounts components through Fresco's real Vue renderer without loading the
native terminal binding. The same ESM helpers work in Vitest and in plain Node test suites.

```ts filename="semantic-queries.test.ts"
import assert from "node:assert/strict";
import { getByRole, renderTui } from "@vizejs/fresco/testing";
import { test } from "vitest";
import { h } from "vue";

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

Each displayed module is complete. To run one without Vitest, import `test` from `node:test` and run
`node --import tsx --test`; the Fresco API and assertions remain the same.

## Frames and input

`renderTui` records a plain terminal frame, deterministic screen-reader output, a serializable host
tree, and the exact native protocol nodes for every explicit capture. Its `input` driver covers
keys, printable text, paste, resize, mouse, terminal focus, and IME composition events.

```ts filename="frames-input.test.ts"
import assert from "node:assert/strict";
import { TextInput } from "@vizejs/fresco";
import { renderTui } from "@vizejs/fresco/testing";
import { test } from "vitest";
import { h, ref } from "vue";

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
