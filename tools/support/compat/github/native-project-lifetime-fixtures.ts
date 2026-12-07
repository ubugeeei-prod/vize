// One closed project-handle ABI correction. Existing DTO and observer authorities stay intact.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

type Read = (side: "base" | "head", path: string) => Buffer | null;
type Pin = { path: string; sha256: string };
type Source = { path: string; before: string | null; after: string };
type Registration = {
  id: string;
  state: string;
  qualificationCredit: boolean;
  sources: Source[];
  inputs: Pin[];
  tests: (Pin & { selector: string; input: string })[];
  producers: Pin[];
  unchanged: Pin[];
};
const registrationSha256 = "e78d14306fff4480e0af339581f74e8b642770f9bc1e20aa3800809403dea7ad";
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
function pinned(read: Read, side: "base" | "head", path: string, expected: string): Buffer {
  assert.match(path, /^(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+$/);
  assert.match(expected, /^[a-f0-9]{64}$/);
  const bytes = read(side, path);
  assert.ok(bytes, `missing ${side} project-lifetime input: ${path}`);
  assert.equal(hash(bytes), expected, `changed ${side} project-lifetime input: ${path}`);
  return bytes;
}

export function newNativeProjectLifetimeCases(previous: unknown, current: unknown, read: Read) {
  const empty = { ids: [] as string[], sources: new Set<string>() };
  if (previous !== undefined) {
    assert.deepEqual(current, previous, "historical project-lifetime registration changed");
    return empty;
  }
  if (current === undefined) return empty;
  assert.ok(Array.isArray(current) && current.length === 1);
  const row = current[0] as Registration;
  assert.equal(
    hash(JSON.stringify(row)),
    registrationSha256,
    "unreviewed project-lifetime closure",
  );
  assert.equal(row.id, "typechecker/protocol/native-project-lifetime-14549");
  assert.equal(row.state, "active");
  assert.equal(row.qualificationCredit, false, "registration alone is not execution evidence");
  const sources = new Set<string>();
  for (const source of row.sources) {
    if (source.before === null) assert.equal(read("base", source.path), null);
    else pinned(read, "base", source.path, source.before);
    pinned(read, "head", source.path, source.after);
    sources.add(source.path);
  }
  for (const input of [...row.inputs, ...row.producers])
    pinned(read, "head", input.path, input.sha256);
  for (const test of row.tests) {
    const bytes = pinned(read, "head", test.path, test.sha256).toString("utf8");
    const name = test.selector.split("::").at(-1)!;
    assert.ok(bytes.includes(`fn ${name}(`), "missing project-lifetime consumer");
    assert.ok(bytes.includes(test.input), "pinned input has no real consumer");
    sources.add(test.path);
  }
  for (const input of row.unchanged) {
    pinned(read, "base", input.path, input.sha256);
    pinned(read, "head", input.path, input.sha256);
  }
  return { ids: [row.id], sources };
}
