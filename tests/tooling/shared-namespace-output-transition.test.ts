import assert from "node:assert/strict";
import test from "node:test";

import {
  beforeSharedNamespace,
  forwardSharedNamespace,
} from "../_helpers/shared-namespace-output-transition.ts";

test("the shared namespace transition restores and forwards exactly", () => {
  for (const module of ["vize:virtual-ts", "vize/virtual-ts"]) {
    const helper = (name: string) => `import("${module}").${name}`;
    const base = (reference: (name: string) => string) =>
      [
        `declare function infer<P, E>(value: (props: P) => E): (props: P) => ${reference("__EmitProps")}<E>;`,
        `type args_emit = ${reference("$ListenerArgs")}<${reference("__EmitProps")}<(__vize_emit_bound_0 extends true ? {} : {})>, 'save'>;`,
        `type $StaticEmitProps = ${helper("__EmitProps")}<Emits>;`,
        `type Check = ${reference("$PropChecker")}<typeof Child>;`,
        "",
      ].join("\n");
    for (const exported of [
      "export default __vize_component__;\n",
      "declare const App: typeof __vize_component__;\nexport default App as typeof App;\n",
    ]) {
      const previous = base(helper) + exported;
      const current =
        base((name) => `__vize_shared.${name}`) +
        `import type * as __vize_shared from '${module}';\n${exported}`;
      assert.equal(forwardSharedNamespace(previous), current);
      assert.equal(beforeSharedNamespace(current), previous);
    }
  }
  const standalone =
    "type __Check = $PropChecker<typeof Child>;\nexport default __vize_component__;\n";
  assert.equal(forwardSharedNamespace(standalone), standalone);
  assert.equal(beforeSharedNamespace(standalone), standalone);
  assert.throws(() => beforeSharedNamespace("type A = __vize_shared.B;\n"), /has its import/);
});
