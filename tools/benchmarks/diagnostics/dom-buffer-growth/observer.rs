//! Diagnostic only: direct text, capacity, links and map observations.
use serde_json::{Value, json};
use vize_l0::pass::NoObserver;
use vize_l0::{Allocator, TemplateSyntaxMode};
use vize_l1::markup::parse;
use vize_l1_to_l2::lower;
use vize_l1_to_l2::lower::LegacyCaps;
use vize_l4::targets::dom::artifact::{
    DomEmitOptions, DomEmitSections, emit_dom,
    emit_dom_source_recorded_with_options_slot_scope_environment_and_syntax,
};
use vize_l4::write::{EmitDocument, SpanLink};

fn link_value(link: &SpanLink) -> Value {
    json!({
        "generated_start": link.generated.start,
        "generated_end": link.generated.end,
        "authored_start": link.authored.start,
        "authored_end": link.authored.end,
        "name": link.name.as_ref().map(|name| name.as_str()),
        "segment": link.segment,
    })
}

fn sections_value(sections: &DomEmitSections) -> Value {
    json!({
        "imports_len": sections.imports_len,
        "assets_start": sections.assets_start,
        "assets_end": sections.assets_end,
        "return_expr_start": sections.return_expr_start,
        "return_expr_end": sections.return_expr_end,
    })
}

fn main() {
    for path in std::env::args().skip(1) {
        let source = std::fs::read_to_string(&path).expect("read pinned fixture");
        let allocator = Allocator::new();
        let (tree, errors) = parse(&allocator, &source);
        assert_eq!(errors.len(), 0, "pinned input has parser errors: {path}");
        let mut lowered = lower(&allocator, &tree, &errors);
        assert_eq!(
            lowered.diagnostics.len(),
            0,
            "pinned input has lowering diagnostics: {path}"
        );
        let facts = vize_l1_to_l2::pass::run_transform(&mut lowered, &mut NoObserver);
        let plain = emit_dom(&lowered, &facts).expect("original benchmark API emits");
        let mut recorded = emit_dom_source_recorded_with_options_slot_scope_environment_and_syntax(
            &allocator,
            &source,
            LegacyCaps::VUE3,
            &DomEmitOptions::DEFAULT,
            false,
            false,
            true,
            TemplateSyntaxMode::Standard,
            None,
            false,
        )
        .expect("public recorded API emits");
        assert_eq!(
            plain, recorded.emit,
            "recording changes the emitted module: {path}"
        );
        assert!(
            !recorded.links.is_empty(),
            "recorded control has no links: {path}"
        );
        let links: Vec<Value> = recorded.links.iter().map(link_value).collect();
        let composed: Vec<Value> = recorded
            .composed
            .iter()
            .map(|(at, link)| json!({"at": at, "link": link_value(link)}))
            .collect();
        let standalone_map = EmitDocument::from_parts(plain.code.clone(), recorded.links.clone())
            .source_map("Growth.vue", &source);
        recorded.merge_composed();
        let merged_links: Vec<Value> = recorded.links.iter().map(link_value).collect();
        for link in &recorded.links {
            for offset in [link.generated.start, link.generated.end] {
                assert!(
                    plain.code.is_char_boundary(offset as usize),
                    "generated UTF-8 boundary"
                );
            }
            for offset in [link.authored.start, link.authored.end] {
                assert!(
                    source.is_char_boundary(offset as usize),
                    "authored UTF-8 boundary"
                );
            }
        }
        let merged_map = EmitDocument::from_parts(plain.code.clone(), recorded.links.clone())
            .source_map("Growth.vue", &source);
        for map in [&standalone_map, &merged_map] {
            let value: Value = serde_json::from_str(map.as_str()).expect("v3 map JSON");
            assert!(
                !value["mappings"]
                    .as_str()
                    .expect("mappings string")
                    .is_empty()
            );
        }
        let unicode_positions: Vec<Value> = source
            .char_indices()
            .filter(|(_, character)| !character.is_ascii())
            .map(|(offset, character)| {
                let mut bytes = [0; 4];
                let text = character.encode_utf8(&mut bytes);
                json!({"text": text, "byte_start": offset, "byte_end": offset + text.len()})
            })
            .collect();
        let helpers: Vec<Value> = plain
            .helpers
            .imports()
            .map(|(export, alias)| json!([export, alias]))
            .collect();
        let assembled = plain.assembled();
        let links_json = serde_json::to_string(&links).expect("serialize ordered links");
        let composed_json =
            serde_json::to_string(&composed).expect("serialize ordered composed links");
        let merged_links_json =
            serde_json::to_string(&merged_links).expect("serialize ordered merged links");
        println!("{}", serde_json::to_string(&json!({
            "input_path": path,
            "parse_error_count": errors.len(),
            "lowering_diagnostic_count": lowered.diagnostics.len(),
            "op_count": lowered.op_count,
            "scope_count": lowered.artifact.scopes.len(),
            "preamble": plain.preamble.as_str(),
            "code": plain.code.as_str(),
            "assembled": assembled.as_str(),
            "sections": sections_value(&plain.sections),
            "helpers": helpers,
            "capacities": {
                "code_bytes": plain.code.len(), "code_capacity": plain.code.capacity(),
                "preamble_bytes": plain.preamble.len(), "preamble_capacity": plain.preamble.capacity(),
                "recorded_code_capacity": recorded.emit.code.capacity(),
                "recorded_preamble_capacity": recorded.emit.preamble.capacity(),
            },
            "links": links, "composed": composed, "merged_links": merged_links,
            "links_json": links_json, "composed_json": composed_json, "merged_links_json": merged_links_json,
            "standalone_map": standalone_map.as_str(), "merged_map": merged_map.as_str(),
            "unicode_positions": unicode_positions,
        })).expect("serialize complete observation"));
    }
}
