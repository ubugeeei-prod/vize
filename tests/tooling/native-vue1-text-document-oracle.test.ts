import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { observe, type Observation, type Scope } from "./support/vue1-pinned-getter.ts";
import {
  utf8Slice,
  verifyGetter,
  verifyOutcome,
  type Case,
  type Control,
} from "./support/vue1-text-document-judge.ts";

const fixtureUrl = new URL(
  "../../crates/vize_glyph/tests/fixtures/native-vue1-text-doc-1.0.28.json",
  import.meta.url,
);
const fixtureBytes = readFileSync(fixtureUrl);
const packet = JSON.parse(fixtureBytes.toString("utf8")) as {
  schema: string;
  version: number;
  vueVersion: string;
  nativeCapture: null;
  scopes: Record<string, Scope>;
  cases: Case[];
  primaryControls: Control[];
};
const environments = ["test", "production"] as const;
const scope = (name: string) => {
  const declaration = packet.scopes[name];
  assert.ok(declaration, `independently declared scope ${name}`);
  return declaration;
};
const callbackObservations = packet.cases.map((entry) => ({
  id: entry.id,
  environments: Object.fromEntries(
    environments.map((environment) => [
      environment,
      {
        before: observe(entry.primary.before.input, environment, scope(entry.primary.scope)),
        after: observe(entry.primary.after.input, environment, scope(entry.primary.scope)),
      },
    ]),
  ),
}));
const controlObservations = packet.primaryControls.map((entry) => ({
  id: entry.id,
  environments: Object.fromEntries(
    environments.map((environment) => [
      environment,
      observe(entry.input, environment, scope(entry.scope)),
    ]),
  ),
}));

test("independent complete Vue1 LF goldens retain actual official getter values and effects", () => {
  assert.equal(packet.schema, "vize.native-vue1-text-document-reference");
  assert.equal(packet.version, 1);
  assert.equal(packet.vueVersion, "1.0.28");
  assert.equal(packet.nativeCapture, null, "no execution receipt is fabricated into the reference");
  assert.equal(packet.cases.length, 64);
  assert.equal(new Set(packet.cases.map((entry) => entry.id)).size, 64);
  for (const [index, entry] of packet.cases.entries()) {
    assert.equal(utf8Slice(entry.source, entry.callbackSpan), entry.callback);
    utf8Slice(entry.source, entry.blockSpan);
    assert.ok(
      entry.callbackSpan[0] >= entry.blockSpan[0] && entry.callbackSpan[1] <= entry.blockSpan[1],
    );
    assert.ok(entry.path.length > 0 && entry.path.every((n) => Number.isSafeInteger(n) && n >= 0));
    assert.equal(entry.lineEnding, "Lf");
    assert.ok(!entry.expected.includes("\r"));
    const observed = callbackObservations[index];
    assert.equal(observed.id, entry.id);
    for (const environment of environments) {
      const actual = observed.environments[environment] as {
        before: Observation;
        after: Observation;
      };
      for (const which of ["before", "after"] as const) {
        const expected = entry.primary[which];
        const current = actual[which];
        const label = `${entry.id} ${which} ${environment}`;
        assert.equal(current.stage, "decoded-callback");
        assert.equal(current.input, expected.input);
        assert.deepEqual(current.tokens, expected.tokens, label);
        assert.equal(current.expression, expected.expression, label);
        verifyGetter(current, expected.getterBody, label);
        verifyOutcome(current, entry.primary.outcomes[environment], label);
        assert.equal(current.noop, false, "equal noop is never semantic acceptance");
        assert.equal(current.result?.kind, "return");
        if (current.result?.kind === "return")
          assert.notEqual(
            current.result.value.kind,
            "undefined",
            "equal undefined is never semantic acceptance",
          );
        if (entry.primary.scope !== "constants") assert.ok(current.trace.length > 0);
      }
    }
  }
});

test("whole official Vue1 malformed, comment, Unicode and thrown outcomes remain labelled controls", () => {
  assert.equal(packet.primaryControls.length, 8);
  for (const [index, entry] of packet.primaryControls.entries()) {
    assert.equal(entry.semanticCredit, false);
    const observed = controlObservations[index];
    assert.equal(observed.id, entry.id);
    for (const environment of environments) {
      const current = observed.environments[environment] as Observation;
      const label = `${entry.id} ${environment}`;
      assert.equal(current.input, entry.input);
      assert.deepEqual(current.tokens, entry.tokens, label);
      assert.equal(current.expression, entry.expression, label);
      verifyGetter(current, entry.getterBody, label);
      verifyOutcome(current, entry.outcomes[environment], label);
    }
  }
});
