#![expect(
    clippy::expect_used,
    reason = "finite conversion controls require complete map and writer results"
)]

use super::Cursor;
use crate::JsxOutputMode;
use crate::compile::JsxComponent;
use crate::compile::authored_module::mapped::{ModuleWriter, byte_offset};
use crate::emission::RootSourceMap;
use crate::vdom::VdomComponent;
use vize_atelier_core::codegen::source_map::SourceMapBuilder;

#[test]
fn monotone_utf16_queries_keep_every_old_position_and_invalid_boundary() {
    for text in ["", "ascii", "日😀\r\né\n", "\r\n\n\r", "😀é終"] {
        let mut cursor = Cursor::new(text);
        for line in 0..=text.len() as u32 + 2 {
            for column in 0..=text.len() as u32 + 2 {
                assert_eq!(
                    cursor.offset(line, column),
                    byte_offset(text, line, column),
                    "{text:?} at {line}:{column}"
                );
            }
        }
        assert!(cursor.scanned_bytes <= text.len());
    }
}

#[test]
fn dense_long_line_queries_consume_each_source_byte_once() {
    for length in [64, 128, 256, 512, 1024, 4096] {
        let text = "日😀x".repeat(length);
        let mut cursor = Cursor::new(&text);
        for column in 0..=4 * length as u32 {
            let base = (column as usize / 4) * "日😀x".len();
            let expected = match column % 4 {
                0 => Some(base),
                1 => Some(base + "日".len()),
                2 => None,
                _ => Some(base + "日😀".len()),
            };
            assert_eq!(cursor.offset(0, column), expected);
        }
        assert_eq!(cursor.scanned_bytes, text.len());
    }
}

fn component(source: &str, text: &str) -> JsxComponent {
    let mut map = SourceMapBuilder::new();
    map.add_named(0, source.len() as u32, "end");
    map.add_raw(text.len(), 0);
    map.add_named(0, 0, "start");
    JsxComponent::Vdom(VdomComponent {
        component_name: None,
        component_setup: None,
        mode: JsxOutputMode::Vdom,
        code: vize_shared_lib::cstr!("!!{text}"),
        preamble: "".into(),
        map: Some(map.finish(text, "module.jsx", source)),
        scoped_style: None,
    })
}

#[test]
fn complete_multiroot_module_map_and_names_match_the_old_writer() {
    let source = "// 日本😀\r\nconst value = '終';\n";
    let components = [
        component(source, "日😀\nalpha"),
        component(source, "é\r\nβ"),
    ];
    let origins = [
        RootSourceMap {
            json: None,
            code_start: 2,
        },
        RootSourceMap {
            json: None,
            code_start: 2,
        },
    ];
    let mut old =
        ModuleWriter::new(source, &components, &origins, true, false).expect("old mapped writer");
    let mut indexed = ModuleWriter::new(source, &components, &origins, true, true)
        .expect("indexed mapped writer");
    assert!(old.indexed.is_none());
    assert!(indexed.indexed.is_some());
    for writer in [&mut old, &mut indexed] {
        writer
            .authored(0, source.len() as u32)
            .expect("authored source");
        for (index, component) in components.iter().enumerate() {
            writer.synthetic("\n");
            // Both slices use the same producer map and preserve raw/named
            // tie order; indexed queries are never repeated for either slice.
            writer.generated(index, 0, 2).expect("unmapped preamble");
            writer
                .generated(index, 2, component.code().len())
                .expect("mapped body");
        }
    }
    assert_eq!(indexed.finish("module.jsx"), old.finish("module.jsx"));
    let plain =
        ModuleWriter::new(source, &components, &origins, false, true).expect("unmapped writer");
    assert!(plain.indexed.is_none());
    assert!(plain.maps.is_empty());
}
