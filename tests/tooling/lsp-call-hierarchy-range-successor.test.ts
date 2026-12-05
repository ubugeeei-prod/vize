import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  CALL_HIERARCHY_RANGE_ID,
  verifyCallHierarchyRangeSuccessor,
  withCallHierarchyRangeSuccessor,
} from "../differential/lsp-call-hierarchy-range-successor.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const history = "tests/_fixtures/differential/lsp-history";
const read = (relative: string) => fs.readFileSync(path.join(root, history, relative));
const beforeBytes = read("project-call-hierarchy-6272/expected.json");
const before = JSON.parse(beforeBytes.toString("utf8"));
const after = JSON.parse(read("call-hierarchy-range-successor-14469/after.json").toString("utf8"));
const files = JSON.parse(read("project-call-hierarchy-6272/case.json").toString("utf8")).files;

test("the complete captured successor changes only the two authored caller spans", () => {
  verifyCallHierarchyRangeSuccessor(before, after, files);
  assert.deepEqual(
    withCallHierarchyRangeSuccessor(root, CALL_HIERARCHY_RANGE_ID, beforeBytes, before),
    after,
  );
  assert.deepEqual(
    JSON.parse(beforeBytes.toString("utf8")),
    before,
    "original packet is immutable",
  );
});

test("other historical cases retain their existing successor and response", () => {
  const previous = { untouched: true };
  assert.equal(
    withCallHierarchyRangeSuccessor(root, "other-case", Buffer.alloc(0), previous),
    previous,
  );
});

test("range recovery cannot widen the authenticated authored function", () => {
  const changed = structuredClone(after);
  changed[0].result[0].range.end.character++;
  assert.throws(() => verifyCallHierarchyRangeSuccessor(before, changed, files));
});

test("selection, caller sites, foreign URIs and other leaf ranges remain exact", () => {
  for (const field of ["selection", "site", "foreign", "leaf"] as const) {
    const changed = structuredClone(after);
    if (field === "selection") changed[0].result[0].selectionRange.start.character++;
    if (field === "site") changed[3].result[0].fromRanges[0].end.character++;
    if (field === "foreign") changed[3].result[1].from.uri = "${workspace}/Foreign.vue";
    if (field === "leaf") changed[2].result[0].to.range.start.line++;
    assert.throws(() => verifyCallHierarchyRangeSuccessor(before, changed, files), field);
  }
});

test("missing, reordered and mutated response fields cannot enter the successor", () => {
  const missing = structuredClone(after);
  missing.pop();
  assert.throws(() => verifyCallHierarchyRangeSuccessor(before, missing, files));
  const reordered = structuredClone(after);
  reordered[3].result.reverse();
  assert.throws(() => verifyCallHierarchyRangeSuccessor(before, reordered, files));
  const changed = structuredClone(after);
  changed[1].result[0].to.kind++;
  assert.throws(() => verifyCallHierarchyRangeSuccessor(before, changed, files));
});

test("other authored prefixes, generated code and foreign sources cannot own these spans", () => {
  for (const prefix of ["const extra = 1;\n", "// other authored prefix\n", "/* incomplete\n"]) {
    assert.throws(() =>
      verifyCallHierarchyRangeSuccessor(before, after, {
        ...files,
        "App.vue": prefix + files["App.vue"],
      }),
    );
  }
  assert.throws(() =>
    verifyCallHierarchyRangeSuccessor(before, after, {
      ...files,
      "App.vue": files["Closed.vue"],
    }),
  );
});

test("the historical before packet cannot already contain a different range", () => {
  const changed = structuredClone(before);
  changed[0].result[0].range.start.character--;
  assert.throws(() => verifyCallHierarchyRangeSuccessor(changed, after, files));
});
