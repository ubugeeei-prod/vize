//! Independent v3 consumer checks over real public TSRX compiler output.
#![expect(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "real compiler and independent consumer oracles must produce successful bounded fixture results"
)]
use oxc_sourcemap::SourceMap;
use vize_l4::lang::tsrx::{CompileOptions, Target, compile};

const FILENAME: &str = "/src/日本-é-😀.tsrx";
fn erasure_modes() -> &'static [bool] {
    if cfg!(feature = "typescript") {
        &[false, true]
    } else {
        &[false]
    }
}

fn position(text: &str, byte: usize) -> (u32, u32) {
    let before = &text[..byte];
    let line = before.bytes().filter(|byte| *byte == b'\n').count();
    let start = before.rfind('\n').map_or(0, |at| at + 1);
    (line as u32, text[start..byte].encode_utf16().count() as u32)
}

fn assert_point(map: &SourceMap<'_>, generated: &str, at: usize, source: &str, expected: usize) {
    let lookup = map.generate_lookup_table();
    let (line, column) = position(generated, at);
    let found = map
        .lookup_source_view_token(&lookup, line, column)
        .expect("mapped generated token");
    let (expected_line, expected_column) = position(source, expected);
    assert_eq!(found.get_source(), Some(FILENAME));
    assert_eq!(
        (found.get_src_line(), found.get_src_col()),
        (expected_line, expected_column),
        "generated token at {line}:{column}: {}",
        &generated[at..]
    );
}

#[test]
fn original_unicode_crlf_setup_props_and_template_spans_survive_public_compilation() {
    let source = "const heading = \"é😀\";\r\nexport function Badge({ text }: { text: string }) @{\r\n  const title = text + heading;\r\n  <p data-label=\"é😀\">{title}</p>\r\n}\r\n";
    for &erase_types in erasure_modes() {
        let options = CompileOptions {
            filename: FILENAME,
            target: Target::Dom,
            source_map: false,
            erase_types,
        };
        let plain = compile(source, &options).expect("existing module compiles");
        assert!(plain.map.is_none());
        let mapped = compile(
            source,
            &CompileOptions {
                source_map: true,
                ..options
            },
        )
        .expect("mapped module compiles");
        assert_eq!(
            mapped.code, plain.code,
            "map recording must not change code bytes"
        );
        let raw = mapped.map.as_ref().expect("requested map");
        let fields: serde_json::Value = serde_json::from_str(raw.as_str()).expect("v3 JSON");
        assert_eq!(fields["version"], 3);
        assert_eq!(fields["sources"], serde_json::json!([FILENAME]));
        assert_eq!(fields["sourcesContent"], serde_json::json!([source]));
        let map = SourceMap::from_json_string(raw.as_str()).expect("independent v3 consumer");
        assert_point(
            &map,
            &mapped.code,
            mapped.code.find("title =").expect("setup declaration"),
            source,
            source.find("title =").unwrap(),
        );
        assert_point(
            &map,
            &mapped.code,
            mapped
                .code
                .find("__props.text")
                .expect("rewritten prop read"),
            source,
            source.find("text +").unwrap(),
        );
        assert_point(
            &map,
            &mapped.code,
            mapped.code.rfind("title").expect("render read"),
            source,
            source.rfind("title").unwrap(),
        );
        assert_point(
            &map,
            &mapped.code,
            mapped.code.find("\"p\"").expect("element tag"),
            source,
            source.find("<p").unwrap() + 1,
        );
    }
}

#[test]
fn arrow_component_template_position_stays_in_original_source_after_assembly() {
    let source = "// é😀\r\nexport const Badge = ({ text }: { text: string }) => <p title=\"é😀\">{text}</p>;\r\n";
    for &erase_types in erasure_modes() {
        let options = CompileOptions {
            filename: FILENAME,
            target: Target::Dom,
            source_map: false,
            erase_types,
        };
        let plain = compile(source, &options).expect("existing arrow compiles");
        let mapped = compile(
            source,
            &CompileOptions {
                source_map: true,
                ..options
            },
        )
        .expect("mapped arrow compiles");
        assert_eq!(mapped.code, plain.code);
        let raw = mapped.map.as_ref().unwrap();
        let fields: serde_json::Value = serde_json::from_str(raw.as_str()).unwrap();
        assert_eq!(fields["sourcesContent"], serde_json::json!([source]));
        let map = SourceMap::from_json_string(raw.as_str()).unwrap();
        assert_point(
            &map,
            &mapped.code,
            mapped.code.rfind("__props.text").expect("render prop"),
            source,
            source.rfind("{text}").unwrap() + 1,
        );
    }
}

#[test]
fn unicode_binding_after_combining_cjk_and_astral_text_keeps_original_utf16_position() {
    let source = "export function Badge({ テキスト }: { テキスト: string }) @{\r\n  <b title=\"é日本😀\">{テキスト}</b>\r\n}\r\n";
    for &erase_types in erasure_modes() {
        let options = CompileOptions {
            filename: FILENAME,
            target: Target::Dom,
            source_map: false,
            erase_types,
        };
        let plain = compile(source, &options).expect("existing Unicode bindings compile");
        let mapped = compile(
            source,
            &CompileOptions {
                source_map: true,
                ..options
            },
        )
        .expect("Unicode map compiles");
        assert_eq!(mapped.code, plain.code);
        let raw = mapped.map.as_ref().unwrap();
        let fields: serde_json::Value = serde_json::from_str(raw.as_str()).unwrap();
        assert_eq!(fields["sourcesContent"], serde_json::json!([source]));
        let map = SourceMap::from_json_string(raw.as_str()).unwrap();
        assert_point(
            &map,
            &mapped.code,
            mapped
                .code
                .rfind("__props.テキスト")
                .expect("Unicode prop read"),
            source,
            source.rfind("{テキスト}").unwrap() + 1,
        );
    }
}

#[test]
fn relocated_default_factory_retains_its_original_parameter_expression_span() {
    let source =
        "export function Badge({ text = [\"é😀\"] }: { text?: string[] }) @{ <p>{text}</p> }\r\n";
    for &erase_types in erasure_modes() {
        let options = CompileOptions {
            filename: FILENAME,
            target: Target::Dom,
            source_map: false,
            erase_types,
        };
        let plain = compile(source, &options).expect("existing default factory compiles");
        let mapped = compile(
            source,
            &CompileOptions {
                source_map: true,
                ..options
            },
        )
        .expect("default factory map compiles");
        assert_eq!(mapped.code, plain.code);
        let raw = mapped.map.as_ref().unwrap();
        let map = SourceMap::from_json_string(raw.as_str()).unwrap();
        assert_point(
            &map,
            &mapped.code,
            mapped.code.rfind("[\"é😀\"]").expect("relocated default"),
            source,
            source.find("[\"é😀\"]").unwrap(),
        );
    }
}

#[test]
#[cfg(feature = "retained-tsrx")]
fn retained_owner_and_public_entry_produce_identical_original_maps_and_code() {
    let source =
        "// é😀\r\nexport function Badge({ text }: { text: string }) @{ <p>{text}</p> }\r\n";
    for &erase_types in erasure_modes() {
        for source_map in [false, true] {
            let options = CompileOptions {
                filename: FILENAME,
                target: Target::Dom,
                source_map,
                erase_types,
            };
            let public = compile(source, &options).expect("public entry compiles");
            let retained = vize_l1_to_l2::lower::tsrx::with_prepared(source, |prepared| {
                vize_l4::lang::tsrx::compile_prepared(prepared, &options)
            })
            .expect("retained original owner compiles");
            assert_eq!(retained, public);
        }
    }
}

#[test]
fn type_only_host_module_preserves_code_and_original_content_without_invented_erased_anchors() {
    let source = "type Only = { x: string };\r\n";
    for &erase_types in erasure_modes() {
        let options = CompileOptions {
            filename: FILENAME,
            target: Target::Dom,
            source_map: false,
            erase_types,
        };
        let plain = compile(source, &options).expect("zero-region type-only module compiles");
        assert!(plain.map.is_none());
        let mapped = compile(
            source,
            &CompileOptions {
                source_map: true,
                ..options
            },
        )
        .expect("zero-region type-only module returns requested map");
        assert_eq!(mapped.code, plain.code);
        let raw = mapped.map.as_ref().expect("requested type-only map");
        let fields: serde_json::Value = serde_json::from_str(raw.as_str()).unwrap();
        assert_eq!(fields["version"], 3);
        assert_eq!(fields["sources"], serde_json::json!([FILENAME]));
        assert_eq!(fields["sourcesContent"], serde_json::json!([source]));
        let map = SourceMap::from_json_string(raw.as_str()).expect("independent v3 consumer");
        if erase_types {
            assert_eq!(
                map.get_tokens()
                    .filter(|token| token.get_source_id().is_some())
                    .count(),
                0,
                "erased types supply no authored anchor"
            );
        } else {
            assert_point(
                &map,
                &mapped.code,
                mapped.code.find("type Only").unwrap(),
                source,
                0,
            );
        }
    }
}
