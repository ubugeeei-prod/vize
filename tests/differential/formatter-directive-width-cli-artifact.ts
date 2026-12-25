import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { assertPreservedFormatterCase } from "./formatter-dialect-promotion.ts";
import { assertSortedCases } from "./harness.mjs";
import { sha256 } from "./manifest.mjs";

// Preserve the audit's original thirteen CLI obligations. The three later
// cases are qualified separately and never become historical execution credit.
const AUTHORITY = {
  path: "tests/_fixtures/differential/formatter/manifest.json",
  originalSha256: "e7599dded43e381bef1eea4a52213a8ca890a3346f728c071edef9ea75809ec2",
  mainSha256: "fe1722a057dc6996f067889863e209732f3fc1e3784d75544194533109c96f4b",
  originalAsset:
    "tests/_fixtures/differential/formatter-regressions/directive-print-width-7876/shared-manifest.eed471b.original.json.txt",
  mainAsset:
    "tests/_fixtures/differential/formatter-regressions/directive-print-width-7876/shared-manifest.b1b9895.main.json.txt",
  originalCases: 13,
  mainCases: 15,
  addedCase: "formatter/sfc/directive-prefix-print-width",
} as const;

export function preservedDirectiveWidthCliManifest(
  root: string,
  pin: { path: string; sha256: string; cases: number },
  current: Buffer,
): Buffer | null {
  if (pin.path !== AUTHORITY.path) return null;
  assert.equal(pin.sha256, AUTHORITY.originalSha256, "original CLI manifest pin changed");
  assert.equal(pin.cases, AUTHORITY.originalCases, "original CLI case count changed");
  if (sha256(current) === AUTHORITY.originalSha256) return null;
  // The shared manifest keeps growing as fixtures are added, so it is not pinned.
  // Its original thirteen cases must stay first and unchanged.
  const base = fs.realpathSync(root);
  function preserved(asset: string, digest: string) {
    const file = fs.realpathSync(path.resolve(base, asset));
    const relative = path.relative(base, file);
    assert(relative && !relative.startsWith("..") && !path.isAbsolute(relative));
    const bytes = fs.readFileSync(file);
    assert.equal(sha256(bytes), digest, "preserved CLI manifest changed");
    return bytes;
  }
  const original = preserved(AUTHORITY.originalAsset, AUTHORITY.originalSha256);
  const main = JSON.parse(preserved(AUTHORITY.mainAsset, AUTHORITY.mainSha256).toString());
  const before = JSON.parse(original.toString());
  const after = JSON.parse(current.toString());
  const { cases: originalCases, ...originalEnvelope } = before;
  const { cases: mainCases, ...mainEnvelope } = main;
  const { cases: currentCases, ...currentEnvelope } = after;
  assert.deepEqual(currentEnvelope, originalEnvelope, "CLI envelope changed");
  assert.deepEqual(mainEnvelope, originalEnvelope, "main CLI envelope changed");
  assert.equal(originalCases.length, AUTHORITY.originalCases);
  assert.equal(mainCases.length, AUTHORITY.mainCases);
  assert.deepEqual(mainCases.slice(0, AUTHORITY.originalCases), originalCases);
  assert.deepEqual(
    mainCases.slice(AUTHORITY.originalCases).map((item: any) => item.id),
    [
      "formatter/sfc/script-trailing-line-comment-parens",
      "formatter/sfc/typed-arrow-last-argument",
    ],
  );
  assertSortedCases(currentCases);
  const currentById = new Map(currentCases.map((item: any) => [item.id, item]));
  for (const item of originalCases)
    assertPreservedFormatterCase(currentById.get(item.id) as any, item);
  assert(
    currentCases.some((item: any) => item.id === AUTHORITY.addedCase),
    "directive width CLI case removed",
  );
  return original;
}
