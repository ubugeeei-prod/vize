import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { offsetToPosition } from "./lsp/assertions.ts";
import type { LspDiagnostic } from "./lsp/protocol.ts";
import { diagnosticEvidence, normalizeDiagnostics } from "./real-project-lsp-authored-utils.ts";

// These repositories have no SFC. Pin real sources independently of the
// synthetic Vue probe and never count them as template-binding evidence.
const inputs = new Map<string, string>([
  ["docsify", "src/core/Docsify.js"],
  ["vue-native-core", "src/compiler/directives/bind.js"],
  ["wakapi", "static/assets/js/components/entity-filter.js"],
  ["petite-vue", "src/app.ts"],
]);

export function scriptInput(id: string) {
  const file = inputs.get(id);
  assert.ok(file, id + " needs an authored script for the zero-SFC lifecycle");
  return file;
}

export async function exerciseScriptEdit(
  source: string,
  original: LspDiagnostic[],
  change: (text: string, version: number) => Promise<LspDiagnostic[]>,
) {
  const prefix = source + "\nconst __vizeProbe = ";
  const broken = await change(prefix + ";\n", 2);
  const range = {
    start: offsetToPosition(prefix, prefix.length),
    end: offsetToPosition(prefix + ";", prefix.length + 1),
  };
  const expected = {
    code: 1109,
    message: "Expression expected.",
    range,
    severity: 1,
    source: "vize/types",
  };
  const injected = broken.filter((item) => item.range?.start?.line === range.start.line);
  assert.deepEqual(injected, [expected]);
  assert.deepEqual(
    normalizeDiagnostics(broken.filter((item) => item !== injected[0])),
    normalizeDiagnostics(original),
    "the script edit must add exactly TS1109 at the missing expression",
  );
  const repaired = await change(source, 3);
  assert.deepEqual(
    normalizeDiagnostics(repaired),
    normalizeDiagnostics(original),
    "script repair must restore every original diagnostic",
  );
  return {
    sourceSha256: createHash("sha256").update(source).digest("hex"),
    broken: diagnosticEvidence(broken),
    repaired: diagnosticEvidence(repaired),
  };
}
