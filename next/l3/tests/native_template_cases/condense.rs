use crate::{Allocator, NodeId, Op, build_template_dom_decisions, check, owner};
use serde_json::{Value, json};
use vize_ir_l1::markup::SurfaceChild;
use vize_ir_l3::decision::dom::DomChild;

#[test]
fn all_twenty_four_pinned_static_root_packets_retain_complete_file_and_l3_order() {
    let packet: Value = serde_json::from_str(include_str!(
        "../../../l1/tests/fixtures/native-root-text-vue-3.5.35.json"
    ))
    .map_err(|_| "pinned upstream packet")
    .expect("pinned upstream packet");
    check(packet["vueVersion"] == "3.5.35").expect("original invariant");
    let mut executed = 0;
    for case in packet["cases"].as_array().expect("complete cases") {
        let slots = case["rootSlots"].as_array().expect("original slots");
        if case["nativeEligible"] != true
            || slots.iter().any(|slot| slot["kind"] == "interpolation")
        {
            continue;
        }
        executed += 1;
        let source = case["source"].as_str().expect("whole original source");
        let texts = case["rootText"]
            .as_array()
            .expect("complete original text facts");
        let expected = expected_ops(slots, texts).expect("original expected ops");
        let arena = Allocator::default();
        let mut original = owner(&arena, source).expect("original owner");
        {
            let mut walk = original
                .begin()
                .map_err(|_| "actual lower start")
                .expect("actual lower start");
            let selected = walk.selected();
            for child in selected.children() {
                if matches!(child.surface(), SurfaceChild::Text(_)) {
                    let receipt = selected
                        .prepare_condensed_root_text(child)
                        .map_err(|_| "genuine original root receipt")
                        .expect("genuine original root receipt");
                    walk.root_text(&receipt)
                        .map_err(|_| "actual cursor text")
                        .expect("actual cursor text");
                } else {
                    walk.child(child)
                        .map_err(|_| "original nontext")
                        .expect("original nontext");
                }
            }
            walk.complete()
                .map_err(|_| "complete original cursor")
                .expect("complete original cursor");
        }
        let output = core::hint::black_box(original.finish());
        let analysis =
            build_template_dom_decisions(output.view().map_err(|_| "view").expect("view"))
                .map_err(|_| "genuine owner analysis")
                .expect("genuine owner analysis");
        check(core::ptr::eq(analysis.owner(), &output)).expect("original invariant");
        check(core::ptr::eq(
            analysis.l2ir(),
            output.file().expect("sole File"),
        ))
        .expect("original invariant");
        check(core::ptr::eq(
            analysis.artifact(),
            analysis.l2ir().artifact(),
        ))
        .expect("original invariant");
        check(core::ptr::eq(analysis.artifact().source(), source)).expect("original invariant");
        check(analysis.l2ir().is_complete()).expect("original invariant");
        let actual = analysis
            .artifact()
            .root()
            .ops
            .iter()
            .map(actual_op)
            .collect::<Result<Vec<_>, _>>()
            .expect("actual operations");
        assert_eq!(
            actual, expected,
            "{}: complete original operation packet",
            case["id"]
        );
        assert_eq!(analysis.artifact().node_count() as usize, expected.len());
        assert_eq!(analysis.tables().nodes.len(), expected.len());
        check(analysis.tables().controls.is_empty()).expect("original invariant");
        let dom = analysis.dom().expect("whole DOM facts");
        check(dom.unsupported().is_empty()).expect("original invariant");
        let actual_children = dom
            .root()
            .children
            .iter()
            .map(|child| match child {
                DomChild::Node(node) => json!({"kind":"node","nodes":[node.index()]}),
                DomChild::Text(text) => json!({
                    "kind":"text",
                    "nodes":text.nodes.iter().map(|node| node.index()).collect::<Vec<_>>(),
                    "dynamic":text.dynamic
                }),
            })
            .collect::<Vec<_>>();
        let expected_children = expected
            .iter()
            .enumerate()
            .map(|(index, op)| {
                if op["kind"] == "text" {
                    json!({"kind":"text","nodes":[index],"dynamic":false})
                } else {
                    json!({"kind":"node","nodes":[index]})
                }
            })
            .collect::<Vec<_>>();
        assert_eq!(
            actual_children, expected_children,
            "{}: all root groups",
            case["id"]
        );
        for (index, op) in analysis.artifact().root().ops.iter().enumerate() {
            let node =
                NodeId::from_index(u32::try_from(index).map_err(|_| "index").expect("index"))
                    .expect("original node");
            check(core::ptr::eq(dom.node(node).expect("DOM node").op(), op))
                .expect("original invariant");
            check(analysis.expression(node).is_none()).expect("original invariant");
        }
        assert_eq!(output.selected().children().len(), slots.len());
    }
    assert_eq!(executed, 24, "every bounded static original root packet");
}

fn expected_ops(slots: &[Value], texts: &[Value]) -> Result<Vec<Value>, &'static str> {
    let mut expected = Vec::new();
    for slot in slots {
        let kind = slot["kind"].as_str().ok_or("original slot kind")?;
        let raw = slot["raw"].as_str().ok_or("original complete raw window")?;
        let content = match kind {
            "text" => {
                let text = texts
                    .iter()
                    .find(|text| text["ordinal"] == slot["ordinal"])
                    .ok_or("independent original text fact")?;
                if text["content"].is_null() {
                    continue;
                }
                text["content"].as_str().ok_or("complete expected text")?
            }
            "comment" => raw
                .strip_prefix("<!--")
                .and_then(|raw| raw.strip_suffix("-->"))
                .ok_or("complete expected comment")?,
            "element" => match raw {
                "<i/>" => "i",
                "<b/>" => "b",
                _ => return Err("bounded independent element witness"),
            },
            _ => return Err("bounded independent root kind"),
        };
        expected.push(json!({"kind":kind,"content":content,"span":slot["span"]}));
    }
    Ok(expected)
}

fn actual_op(op: &Op<'_>) -> Result<Value, &'static str> {
    let (kind, content, span) = match op {
        Op::Text(text) => ("text", text.content, text.span),
        Op::Comment(comment) => ("comment", comment.content, comment.span),
        Op::Element(element) => {
            check(element.attributes.is_empty() && element.bindings.is_empty())?;
            check(element.children.ops.is_empty())?;
            ("element", element.tag, element.span)
        }
        _ => return Err("bounded complete actual op"),
    };
    Ok(json!({"kind":kind,"content":content,"span":[span.start,span.end]}))
}
