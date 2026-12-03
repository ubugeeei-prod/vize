/** Exact7.0.2 serialized state, not standalone proof of source checking. */
import assert from "node:assert/strict";
import { array, number, object, string } from "./native-context-protocol.ts";

export interface NativeSemanticState {
  kind: "unchanged-clean" | "recorded-diagnostics";
  representation: "absent" | "array";
  diagnosticFiles: number[];
  changeFileSet: unknown;
  errors: unknown;
  semanticErrors: unknown;
  checkPending: unknown;
  noCheck: unknown;
}
// microsoft/typescript-go@2bd066d87f5bafd315be9f40889d0a60b9e58e0b:
// snapshottobuildinfo.go:300-317, buildinfotosnapshot.go:141-157,
// buildInfo.go:257-284,463-487. Numeric entries mean UNCACHED, not diagnostics.
export function nativeSemanticState(
  raw: Record<string, unknown>,
  fileCount: number,
): NativeSemanticState {
  const options = object(raw.options);
  for (const [name, value] of [
    ["noCheck", options.noCheck],
    ["checkPending", raw.checkPending],
    ["errors", raw.errors],
    ["semanticErrors", raw.semanticErrors],
  ] as const)
    assert.ok(value === undefined || typeof value === "boolean", `invalid native ${name}`);
  assert.notEqual(options.noCheck, true, "disabled native checking cannot prove coverage");
  assert.notEqual(raw.checkPending, true, "pending native checking cannot prove coverage");
  if (Object.hasOwn(raw, "changeFileSet")) {
    const changed = array(raw.changeFileSet);
    for (const id of changed) assert.ok(number(id) > 0 && number(id) <= fileCount);
    assert.deepEqual(changed, [], "changed native files have unproven semantic coverage");
  }
  const present = Object.hasOwn(raw, "semanticDiagnosticsPerFile");
  const entries = present ? array(raw.semanticDiagnosticsPerFile) : undefined;
  const diagnosticFiles: number[] = [];
  for (const entry of entries ?? []) {
    assert.ok(Array.isArray(entry), "numeric native semantic entry is UNCACHED");
    assert.equal(entry.length, 2);
    const file = number(entry[0]);
    assert.ok(file > 0 && file <= fileCount, "invalid native semantic file ID");
    assert.ok(!diagnosticFiles.includes(file), "duplicate native semantic file ID");
    const diagnostics = array(entry[1]);
    assert.ok(diagnostics.length > 0, "empty native diagnostic row");
    for (const diagnostic of diagnostics) {
      const row = object(diagnostic);
      assert.ok(number(row.code) > 0, "native diagnostic code required");
      assert.ok(string(row.messageKey).length > 0, "native diagnostic message key required");
      for (const name of ["pos", "end", "category"])
        if (row[name] !== undefined)
          assert.ok(number(row[name]) >= 0, `invalid native diagnostic ${name}`);
    }
    diagnosticFiles.push(file);
  }
  const clean = diagnosticFiles.length === 0;
  if (clean) {
    assert.notEqual(raw.errors, true, "clean native state contradicts errors");
    assert.notEqual(raw.semanticErrors, true, "clean native state contradicts semanticErrors");
  }
  return {
    kind: clean ? "unchanged-clean" : "recorded-diagnostics",
    representation: present ? "array" : "absent",
    diagnosticFiles,
    changeFileSet: raw.changeFileSet,
    errors: raw.errors,
    semanticErrors: raw.semanticErrors,
    checkPending: raw.checkPending,
    noCheck: options.noCheck,
  };
}
