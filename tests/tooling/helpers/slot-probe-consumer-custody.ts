// Exact reviewed extensions over the composed 2666 source. This is byte custody,
// not runtime qualification or a source/native certificate.
export const baseCommit = "2666f233bdb588d795e43b6cc7769c55dbf9c2fc";
export const slotProbeConsumerCases = [
  {
    source: "crates/vize_canon/src/projection/expr.rs",
    before: "tests/_fixtures/slot-probe-consumer-custody/canon-expr.before.rs.fixture",
    digest: "5d891f6268404fb49fc668563f98cef8d2bec342517b12a42b64ff641c6d7592",
    additions: [
      "mod slot_probe;\n",
      "            slot_probe::project_callee(document, dialect, component);\n",
      "        Op::SlotProbeLate(probe) | Op::SlotProbeOnce(probe) => {\n            slot_probe::project(document, dialect, probe)\n        }\n        Op::RenderSlotProbeOnce(host) => render_expr::project(document, dialect, host),\n",
    ],
  },
  {
    source: "crates/vize_atelier_vapor/src/l3/retained.rs",
    before: "tests/_fixtures/slot-probe-consumer-custody/vapor-retained.before.rs.fixture",
    digest: "f3d6c8df752252c9a3647f80638037ef704cb63a64365646668582eb3266e049",
    additions: [
      "mod slot_probe;\n",
      "                    Op::SlotProbeLate(probe) | Op::SlotProbeOnce(probe) => {\n                        retained.slot_probe(probe)\n                    }\n                    Op::RenderSlotProbeOnce(host) => retained.render_expr(host, &mut pending),\n",
      "                        retained.callee(component);\n",
    ],
  },
  {
    source: "crates/vize_patina/src/plugin_batch/document.rs",
    before: "tests/_fixtures/slot-probe-consumer-custody/patina-document.before.rs.fixture",
    digest: "29590840dfac7cc440dd8fa6cc76c0ddadcf31a84d4e3065660818ceeddc63f6",
    additions: [
      "mod slot_probe;\n",
      "            Op::SlotProbeLate(probe) | Op::SlotProbeOnce(probe) => self.slot_probe(probe, parent),\n            Op::RenderSlotProbeOnce(host) => self.render_expr(host, parent),\n",
    ],
  },
] as const;

function replaceExact(source: string, current: string, before: string): string {
  const at = source.indexOf(current);
  if (at < 0 || source.indexOf(current, at + current.length) >= 0) {
    throw new Error(`missing or repeated reviewed extension: ${current}`);
  }
  return source.slice(0, at) + before + source.slice(at + current.length);
}

export function recoverSlotProbeExtensions(path: string, source: string): string {
  const entry = slotProbeConsumerCases.find((entry) => entry.source === path);
  if (!entry) return source;
  for (const addition of entry.additions) source = replaceExact(source, addition, "");
  return source;
}

// The parent 2666 packet already includes this separate, exact callee projection
// layer. Preserve its original bytes and recover the earlier RenderExpr owner.
export function recoverParentCalleeExtensions(path: string, source: string): string {
  if (path !== "crates/vize_patina/src/plugin_batch/document.rs") return source;
  source = replaceExact(
    source,
    "#[cfg(test)]\nmod component_callees;\n",
    "",
  );
  source = replaceExact(
    source,
    "                    node.name = Some(component.callee.legacy_transport_name().to_owned());\n",
    "                    node.name = Some(component.name.to_owned());\n",
  );
  source = replaceExact(
    source,
    "                if let Some(value) = component.callee.direct_value() {\n                    // Preserve this public raw packet's former first binding.\n                    // The typed compiler consumes the direct operand itself.\n                    self.push(Some(at as u32), \"ui.bind\", value.span, |node| {\n                        node.name = Some(\"is\".to_owned());\n                        node.value = Some(value.expression.source().to_owned());\n                    });\n                }\n",
    "",
  );
  return source;
}
