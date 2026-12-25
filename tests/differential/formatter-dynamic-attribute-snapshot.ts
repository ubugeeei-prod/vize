// The original manifest's declared hash belongs to the real cc87 Git golden.
// Its live owner later added two custom directives; that is a separate input.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { sha256 } from "./manifest.mjs";

const AUTHORITY =
  "tests/_fixtures/differential/formatter-history/dynamic-attribute-snapshot-authority.json";
const AUTHORITY_SHA256 = "cf47a313afd761a94040e484ef47b609a504c7922ef54d665cf9b69058ee572b";
const SNAPSHOT =
  "formatter/formatter/tests/snapshots/history_template_dynamic_attribute_barriers.snap.txt";
const ORIGINAL = "8ac484028f3a4bb232181ba779333777aa2cadcf6d533c327d8186bb3cc99966";

function readPinned(root: string, artifact: { path: string; sha256: string }) {
  const base = fs.realpathSync(root);
  const file = fs.realpathSync(path.resolve(base, artifact.path));
  const relative = path.relative(base, file);
  assert(relative && !relative.startsWith("..") && !path.isAbsolute(relative));
  const bytes = fs.readFileSync(file);
  assert.equal(sha256(bytes), artifact.sha256, `snapshot authority changed: ${artifact.path}`);
  return bytes;
}

// Restricted lexical checks of two frozen, fully quoted fixtures. They do not
// call Glyph or L1 and cannot obtain expected bytes from the candidate output.
export function quotedWidgetAttributes(source: string) {
  const attributes = [...source.matchAll(/ ([^ =]+)="([^"]*)"/gu)].map((match) => match[0]);
  assert.equal(source, `<Widget${attributes.join("")} />`, "complete authored input changed");
  return attributes;
}

function ownerInput(bytes: Buffer, name: string) {
  assert.match(name, /^[a-z_]+$/u);
  const expression = bytes
    .toString()
    .match(
      new RegExp(`fn ${name}\\(\\) \\{[\\s\\S]*?let source = concat!\\(([\\s\\S]*?)\\n    \\);`),
    );
  assert(expression, "exact input owner is missing");
  const raw = [...expression[1].matchAll(/r#"([\s\S]*?)"#/gu)];
  assert(raw.length > 0);
  assert.match(expression[1].replaceAll(/r#"[\s\S]*?"#/gu, ""), /^[\s,]*$/u);
  return raw.map((match) => match[1]).join("");
}

export function validateDynamicAttributeSnapshots(root: string) {
  const bytes = fs.readFileSync(path.join(root, AUTHORITY));
  assert.equal(sha256(bytes), AUTHORITY_SHA256, "reviewed snapshot authority changed");
  const authority = JSON.parse(bytes.toString());
  assert.equal(authority.schema, "vize.formatter-dynamic-attribute-snapshot-authority");
  assert.equal(authority.version, 1);
  assert.equal(authority.originalSnapshot.sha256, ORIGINAL);
  assert.equal(authority.currentSnapshot.path, SNAPSHOT);
  const original = readPinned(root, authority.originalSnapshot);
  const current = readPinned(root, authority.currentSnapshot);
  const oldInput = ownerInput(
    readPinned(root, authority.historicalSource),
    authority.historicalSource.function,
  );
  const currentInput = ownerInput(
    readPinned(root, authority.currentSource),
    authority.currentSource.function,
  );
  const oldAttributes = quotedWidgetAttributes(oldInput);
  const currentAttributes = quotedWidgetAttributes(currentInput);
  assert.equal(oldAttributes.length, 8);
  assert.equal(currentAttributes.length, 10);
  assert.deepEqual(currentAttributes.slice(0, 8), oldAttributes);
  for (const [snapshot, attributes] of [
    [original, oldAttributes],
    [current, currentAttributes],
  ] as const) {
    const lines = snapshot.toString().split("\n");
    assert.equal(lines[0], "<Widget");
    assert.equal(lines.at(-1), "/>");
    assert.deepEqual(
      lines.slice(1, -1),
      attributes.map((attribute) => ` ${attribute}`),
    );
  }
  const prepared = JSON.parse(
    fs.readFileSync(
      path.join(root, "tests/_fixtures/differential/formatter-history/prepared-manifest.json"),
      "utf8",
    ),
  );
  const fixture = prepared.cases.find(
    (row: { id: string }) => row.id === "prepared/template-dynamic-attribute-barriers",
  );
  assert.equal(readPinned(root, fixture.input).toString(), oldInput);
  assert.equal(fixture.expected.path, SNAPSHOT);
  assert.equal(fixture.expected.sha256, ORIGINAL);
  const added = JSON.parse(readPinned(root, authority.currentManifest).toString());
  assert.equal(added.cases.length, 1);
  assert.equal(readPinned(root, added.cases[0].input).toString(), currentInput);
  assert.deepEqual(added.cases[0].expected, {
    path: SNAPSHOT,
    sha256: authority.currentSnapshot.sha256,
  });
  return { original, current, originalInput: oldInput, currentInput };
}

export function resolvePreservedDynamicAttributeSnapshot(
  root: string,
  artifact: { path: string; sha256: string },
) {
  if (artifact.path !== SNAPSHOT) return null;
  const snapshots = validateDynamicAttributeSnapshots(root);
  if (artifact.sha256 === sha256(snapshots.current)) return null;
  assert.equal(artifact.sha256, ORIGINAL, "unknown dynamic-attribute snapshot declaration");
  return snapshots.original;
}
