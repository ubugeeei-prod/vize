/** Authored successor of the frozen preview packets for request-bound feedback. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const predecessorHashes = {
  default: "19fb57818ead21a79e2f3791be5b7627501f9432f35e8884e8119ce278fa03ca",
  props: "0b1d0447329cf09e821d3c1aa6f75780170122cfe5d967febbe064e8943a10cc",
} as const;

/** Keep every predecessor byte except these reviewed feedback additions. */
export function previewFeedbackSuccessor(
  predecessor: string,
  kind: keyof typeof predecessorHashes,
) {
  assert.equal(createHash("sha256").update(predecessor).digest("hex"), predecessorHashes[kind]);
  let code = predecessor;
  const replace = (before: string, after: string, count = 1) => {
    assert.equal(code.split(before).length - 1, count, `Exact feedback predecessor: ${before}`);
    code = code.replaceAll(before, after);
  };
  replace(
    "window.__museaSetProps(payload.props || {}, payload.attrs || {});",
    "window.__museaSetProps(payload.props || {}, payload.attrs || {}, payload.requestId);",
  );
  if (kind === "props") return code;
  replace(
    "const attrsOverride = shallowRef({});\n",
    "const attrsOverride = shallowRef({});\nlet propsRequestId = null;\nlet propsFeedbackRequestId = null;\n",
  );
  replace(
    "const slotsOverride = reactive({ default: '' });\n\n",
    `const slotsOverride = reactive({ default: '' });

function __museaReportExcludedProps(input, rendered, attrs = {}, renderedAttrs = {}) {
  if (propsRequestId === null || propsFeedbackRequestId === propsRequestId) return;
  propsFeedbackRequestId = propsRequestId;
  const appliedNames = new Set([...Object.keys(rendered), ...Object.keys(renderedAttrs)]);
  const inputNames = new Set([...Object.keys(input), ...Object.keys(attrs)]);
  const names = [...inputNames].filter((name) => !appliedNames.has(name));
  window.parent.postMessage({
    type: 'musea:props-excluded',
    payload: { requestId: propsRequestId, names },
  }, window.location.origin);
}

`,
  );
  replace(
    "window.__museaSetProps = (props, attrs = {}) => {",
    "window.__museaSetProps = (props, attrs = {}, requestId) => {",
    2,
  );
  for (const indent of ["  ", "      "])
    replace(
      `\n${indent}attrsOverride.value = { ...attrs };\n`,
      `\n${indent}attrsOverride.value = { ...attrs };\n${indent}propsRequestId = Number.isSafeInteger(requestId) && requestId > 0 ? requestId : null;\n`,
    );
  replace(
    "        return h(Component, __museaRenderedProps(Component, { ...attrsOverride.value, ...propsOverride.value }), slotFns);",
    `        const input = { ...attrsOverride.value, ...propsOverride.value };
        const rendered = __museaRenderedProps(Component, input);
        __museaReportExcludedProps(input, rendered);
        return h(Component, rendered, slotFns);`,
  );
  return code;
}
