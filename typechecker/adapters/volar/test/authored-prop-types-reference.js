import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { listenerWrapperReference } from "./listener-wrapper-reference.js";
import { publicInstanceReference } from "./public-instance-reference.js";

const digest = (input) => createHash("sha256").update(input).digest("hex");
const before = "f9c8ec10cb0a54edad788184496cefe6d55447afd86b55b585e2dbde113e107b";
const after = "a1dcbc0887b27be526031f58f6d35d2a588452375b2a83c91413f89ead9b76f2";
const previousType =
  "ComponentPropsForTemplate<__Child_CheckProps_0, VueTemplatePublicAttrsType & { string?: unknown; contextmenu?: unknown; onAbort?: unknown; onAnimationcancel?: unknown; onAnimationend?: unknown; ... 677 more ...; webpreferences?: unknown; } & { ...; }>";
const currentType =
  "{ readonly fooBar: string; readonly onSaveItem?: ((value: string) => any) | undefined; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { ...; } & { ...; }";
const related = (type) =>
  `The expected type comes from property 'fooBar' which is declared here on type '${type}'`;

// Preserve the archived packets. A component's checked props now print the
// child's props and Vue's public attrs instead of generated aliases, so only
// the one related message that named the checked type advances.
export function authoredPropTypesReference(packets) {
  assert.equal(digest(JSON.stringify(packets)), before, "closed historical packet image");
  const out = structuredClone(packets);
  const matches = out.filter((row) => row.name === "feature-boundary-diagnostics");
  assert.equal(matches.length, 1, "one closed feature-boundary packet");
  const diagnostic = matches[0].result[1];
  assert.equal(diagnostic.code, 2322, "closed wrong-prop diagnostic");
  assert.equal(diagnostic.relatedInformation.length, 1, "one closed related diagnostic");
  const target = diagnostic.relatedInformation[0];
  assert.equal(target.code, 6500, "closed expected-type related diagnostic");
  assert.equal(target.messageText, related(previousType), "closed historical related message");
  target.messageText = related(currentType);
  assert.equal(digest(JSON.stringify(out)), after, "closed current packet image");
  return out;
}

/** The archived packets advanced through every reviewed successor, in order. */
export function currentPacketReference(packets) {
  return authoredPropTypesReference(listenerWrapperReference(publicInstanceReference(packets)));
}
