import { recoverRetainedSlotExtensions } from "./helpers/retained-slot-consumer-custody.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  recoverParentCalleeExtensions,
  recoverSlotProbeExtensions,
} from "./helpers/slot-probe-consumer-custody.ts";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));
const cases = [
  {
    source: "crates/vize_canon/src/projection/expr.rs",
    before: "tests/_fixtures/byte-custody/crates/vize_canon/src/projection/expr.rs",
    digest: "c0a867ee80e8a32940eb3c13bfdcf5efc5e21a94072cbedec0ba837021c4c3dc",
    additions: [
      "mod render_expr;\n",
      "        Op::RenderExpr(host) => render_expr::project(document, dialect, host),\n",
    ],
  },
  {
    source: "crates/vize_atelier_ssr/src/l4/string_plan/lower.rs",
    before: "tests/_fixtures/byte-custody/crates/vize_atelier_ssr/src/l4/string_plan/lower.rs",
    digest: "afef79a948fcd326402aa70f409679e058928cea37f3e664573349f2abfec1ad",
    additions: [
      "mod render_expr;\n\n",
      "            l2::Op::RenderExpr(host)\n            | l2::Op::RenderSlotProbeOnce(host)\n            | l2::Op::DefaultSlotValue(host)\n            | l2::Op::SlotObjectProperties(host) => self.refuse_render_expr(host),\n",
      `                if let Some(callee) = component.callee.direct_value() {
                    let (partition, fact) = self.consume_fact(callee.span);
                    self.push(
                        Kind::ComponentCallee,
                        partition,
                        callee.span,
                        fact,
                        Some(payload(
                            SsrStringPayloadKind::Expression,
                            callee.expression.source(),
                        )),
                        Source::Callee(callee),
                    );
                }
`,
    ],
    replacements: [
      [
        "            l2::Op::ChildValue(child)\n            | l2::Op::SlotProbeLate(child)\n            | l2::Op::SlotProbeOnce(child) => {\n",
        "            l2::Op::ChildValue(child) => {\n",
      ],
      [
        `                let name = component
                    .callee
                    .asset_name()
                    .map(|name| payload(SsrStringPayloadKind::ComponentName, name));
`,
        "                let name = Some(payload(SsrStringPayloadKind::ComponentName, component.name));\n",
      ],
    ],
  },
  {
    source: "crates/vize_atelier_ssr/src/l4/string_plan.rs",
    before: "tests/_fixtures/byte-custody/crates/vize_atelier_ssr/src/l4/string_plan.rs",
    digest: "f223a188b5b19bebb0486b306d320fcad52bbcd93408affba6d5480fb6b17ba8",
    additions: [
      "    /// A lazy render expression needs an SSR host-expression realization.\n    UnsupportedRenderExpression,\n",
      "    /// The dedicated current direct-value attachment, before ordinary props.\n    Callee(&'r l2::CalleeValue<'a>),\n",
      "    /// One direct callee fact in the same position as its original attachment.\n    ComponentCallee,\n",
    ],
  },
  {
    source: "crates/vize_atelier_vapor/src/l3/retained.rs",
    before: "tests/_fixtures/byte-custody/crates/vize_atelier_vapor/src/l3/retained.rs",
    digest: "f6c8299221832116fd48215aa8ee207c1f97714c62ac088d381d66c6a48afea8",
    additions: [
      "mod render_expr;\n\n",
      "                    Op::RenderExpr(host) => retained.render_expr(host, &mut pending),\n",
    ],
  },
  {
    source: "crates/vize_patina/src/plugin_batch/document.rs",
    before: "tests/_fixtures/render-expr-compatibility/plugin-document.before.rs.fixture",
    digest: "a9afbe9393c56acdc71f09e3c90736b6e34abf056a4629657f36a262d210a9f4",
    additions: [
      "mod render_expr;\n\n",
      "            Op::RenderExpr(host) => self.render_expr(host, parent),\n",
    ],
  },
] as const;

for (const entry of cases) {
  test(`${entry.source}: exact reviewed extension layers recover the frozen owner`, () => {
    const before = read(entry.before);
    assert.equal(createHash("sha256").update(before).digest("hex"), entry.digest);
    let recovered = recoverParentCalleeExtensions(
      entry.source,
      recoverSlotProbeExtensions(
        entry.source,
        recoverRetainedSlotExtensions(entry.source, read(entry.source).toString("utf8")),
      ),
    );
    for (const addition of entry.additions) {
      const at = recovered.indexOf(addition);
      assert.notEqual(at, -1, `missing exact addition: ${addition}`);
      assert.equal(recovered.indexOf(addition, at + addition.length), -1, "duplicate addition");
      recovered = recovered.slice(0, at) + recovered.slice(at + addition.length);
    }
    if ("replacements" in entry)
      for (const [current, original] of entry.replacements) {
        const at = recovered.indexOf(current);
        assert.notEqual(at, -1, `missing exact replacement: ${current}`);
        assert.equal(recovered.indexOf(current, at + current.length), -1, "duplicate replacement");
        recovered = recovered.slice(0, at) + original + recovered.slice(at + current.length);
      }
    assert.deepEqual(Buffer.from(recovered), before);
  });
}
