#![expect(clippy::string_slice, reason = "tests assert by panicking")]
use super::{analyze, generate_virtual_ts};

#[test]
fn commented_native_prop_maps_members_and_keeps_whole_value() {
    let script = "const state = { label: 'ready' }";
    for (attribute, value) in [
        (":title", "state.label + /* 雪 */ state.missing"),
        (":class", "state.label + /* 🧭 */\r\n state.missing"),
        ("v-bind", "{ title: /* 雪 */ state.missing }"),
        (":title.prop", "state.label + // note\nstate.missing"),
        (":title", "state.label + /* c */missing"),
        (":title", "state./* c */missing"),
        (":title", "state.// c\nmissing"),
        (":title", "state.missing"),
        (":title", "state.label + '/* literal */' + state.missing"),
    ] {
        let template = vize_carton::cstr!("<div {attribute}=\"{value}\" />");
        let allocator = vize_carton::Allocator::new();
        let (root, summary) = analyze(&allocator, script, &template, false);
        let output = generate_virtual_ts(&summary, Some(script), Some(&root), 0);
        let mapping = output
            .mapping
            .spans()
            .iter()
            .find(|mapping| {
                output.code[mapping.gen_range.clone()].contains("__vize_native_prop_check_")
            })
            .unwrap();
        let value_start = template.find(value).unwrap();
        let member = "missing";
        let authored = template.find(member).unwrap();
        let generated =
            mapping.gen_range.start + output.code[mapping.gen_range.clone()].find(member).unwrap();
        assert_eq!(
            crate::virtual_ts::mapping::map_generated_range_to_source(
                output.mapping.spans(),
                generated,
                generated + member.len()
            ),
            Some((authored, authored + member.len())),
            "{attribute} {value:?}"
        );
        let stripped = vize_semantic::drawer::strip_js_comments(value);
        assert_eq!(
            mapping
                .sub_spans
                .iter()
                .filter(|s| s.src_range == (value_start..value_start + value.len())
                    && output.code.get(s.gen_range.clone()) == Some(stripped.as_ref()))
                .count(),
            1,
            "whole value needed for lint probes: {attribute} {value:?}"
        );
    }
}
