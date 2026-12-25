//! The native DOM emitter's recorded template links against the
//! compatibility codegen's source map.
//!
//! A source-map request today emits the render code natively and borrows the
//! map of a second, compatibility codegen pass. The native emitter can record
//! the same links while it writes. These cases pin that its recorded map is
//! the compatibility map, byte for byte, over the shared DOM batteries and the
//! generated construct matrix, under the function, prefixed module,
//! `<script setup>` and inlined `<script setup>` surfaces, and that recording
//! leaves the emitted module unchanged.

#![expect(
    clippy::disallowed_types,
    clippy::disallowed_macros,
    clippy::expect_used,
    clippy::indexing_slicing,
    reason = "tests assert by panicking; mismatch reports use std strings"
)]

use std::path::Path;

use vize_atelier_core::options::{
    BindingMetadata, BindingType, CodegenMode, CodegenOptions, CustomElementMatcher,
    TemplateSyntaxMode,
};
use vize_compiler_emitter::targets::dom::artifact::{
    BindingTable, DomEmitMode, DomEmitOptions,
    emit_dom_source_recorded_with_options_slot_scope_environment_and_syntax,
    emit_dom_source_with_options_captured_slot_scope_environment_and_syntax,
};
use vize_compiler_emitter::write::EmitDocument;
use vize_compiler_vdom::{
    DomCompilerOptions,
    compile_template_with_custom_elements_and_template_syntax_and_hoisted_scope_id_with_sections_and_codegen_options,
};
use vize_ir_l1_to_l2::LegacyCaps;
use vize_shared_lib::dump::capture::NoCapture;
use vize_shared_lib::{Allocator, String};

use crate::support;
use crate::support::battery::{dom::DOM_BATTERY, model::MODEL_BATTERY, outlets::OUTLET_BATTERY};

mod loop_items;

const FILENAME: &str = "Recorded.vue";

/// One option surface, spelled for both lanes.
struct Surface {
    name: &'static str,
    compat: DomCompilerOptions,
    bindings: Option<BindingTable>,
}

impl Surface {
    fn new(name: &'static str, compat: DomCompilerOptions) -> Self {
        let bindings = compat
            .binding_metadata
            .as_ref()
            .map(support::bindings::binding_table);
        Self {
            name,
            compat: DomCompilerOptions {
                source_map: true,
                ..compat
            },
            bindings,
        }
    }

    fn native(&self) -> DomEmitOptions<'_> {
        DomEmitOptions {
            mode: match self.compat.mode {
                CodegenMode::Function => DomEmitMode::Function,
                CodegenMode::Module => DomEmitMode::Module,
            },
            prefix_identifiers: self.compat.prefix_identifiers,
            inline: self.compat.inline,
            bindings: self.bindings.as_ref(),
            ..DomEmitOptions::DEFAULT
        }
    }
}

/// `<script setup>` bindings of every kind a template read rewrites
/// differently, over names the batteries use.
fn setup_bindings() -> BindingMetadata {
    support::bindings::script_setup_metadata(&[
        ("msg", BindingType::SetupRef),
        ("ok", BindingType::SetupMaybeRef),
        ("handler", BindingType::SetupConst),
        ("list", BindingType::SetupReactiveConst),
        ("cls", BindingType::SetupLet),
        ("items", BindingType::Props),
        ("Foo", BindingType::SetupConst),
    ])
}

fn surfaces() -> [Surface; 4] {
    let module = DomCompilerOptions {
        mode: CodegenMode::Module,
        prefix_identifiers: true,
        ..Default::default()
    };
    [
        Surface::new("function", DomCompilerOptions::default()),
        Surface::new("module-prefixed", module.clone()),
        Surface::new(
            "setup",
            DomCompilerOptions {
                binding_metadata: Some(setup_bindings()),
                ..module.clone()
            },
        ),
        Surface::new(
            "setup-inline",
            DomCompilerOptions {
                binding_metadata: Some(setup_bindings()),
                inline: true,
                ..module
            },
        ),
    ]
}

/// The compatibility codegen's render code and map.
fn compat(source: &str, options: &DomCompilerOptions) -> Option<(String, String)> {
    let allocator = Allocator::new();
    let (_, errors, result) =
        compile_template_with_custom_elements_and_template_syntax_and_hoisted_scope_id_with_sections_and_codegen_options(
            &allocator,
            source,
            options.clone(),
            TemplateSyntaxMode::Standard,
            None,
            CustomElementMatcher::from_static_predicate(is_never_custom_element),
            CodegenOptions {
                filename: FILENAME.into(),
                ..Default::default()
            },
        );
    if !errors.is_empty() {
        return None;
    }
    Some((result.result.code, result.result.map?))
}

/// The native emitter's render code and the map of its recorded links.
fn recorded(source: &str, surface: &Surface) -> Option<(String, String)> {
    let allocator = Allocator::new();
    let mut caps = LegacyCaps::VUE3;
    if !surface.compat.prefix_identifiers {
        caps.supports_filters = false;
        caps.space_separated_filter_args = false;
    }
    let recorded = emit_dom_source_recorded_with_options_slot_scope_environment_and_syntax(
        &allocator,
        source,
        caps,
        &surface.native(),
        false,
        false,
        true,
        TemplateSyntaxMode::Standard,
        None,
        false,
    )
    .ok()?;
    let plain = emit_dom_source_with_options_captured_slot_scope_environment_and_syntax(
        &allocator,
        source,
        caps,
        &surface.native(),
        false,
        false,
        true,
        TemplateSyntaxMode::Standard,
        &mut NoCapture,
    )
    .expect("the unrecorded emit accepts what the recorded one does");
    assert_eq!(plain, recorded.emit, "recording changed the emitted module");
    let code = recorded.emit.code;
    let map = EmitDocument::from_parts(code.clone(), recorded.links).source_map(FILENAME, source);
    Some((code, map))
}

fn is_never_custom_element(_tag: &str) -> bool {
    false
}

/// Compare every case both lanes compile to the same render code, and
/// return how many were compared.
fn assert_recorded_maps(cases: &[(&str, &str)]) -> usize {
    let mut compared = 0;
    let mut mismatches = Vec::new();
    for surface in surfaces() {
        for (name, source) in cases {
            let Some((compat_code, compat_map)) = compat(source, &surface.compat) else {
                continue;
            };
            let Some((code, map)) = recorded(source, &surface) else {
                continue;
            };
            if code != compat_code {
                continue;
            }
            compared += 1;
            if map != compat_map {
                mismatches.push(format!(
                    "{} / {name}\n  source: {source:?}\n  code: {code:?}\n{}",
                    surface.name,
                    segment_diff(&compat_map, &map, &code, source)
                ));
            }
        }
    }
    assert!(
        mismatches.is_empty(),
        "{} recorded maps differ from the compatibility map:\n{}",
        mismatches.len(),
        mismatches.join("\n")
    );
    compared
}

#[test]
fn recorded_cached_trees_keep_deep_links_on_a_small_stack() {
    let reference_surface = surfaces()
        .into_iter()
        .find(|surface| surface.compat.inline)
        .expect("the setup-inline surface records cached trees");
    // The legacy compatibility entry has no outer stack guard. Keep its
    // identical reference on the caller's ordinary stack; the recorded emit,
    // plain emit, map construction and equality checks stay on the small one.
    let cases = [1, 2].map(|siblings| {
        let mut source = String::from("<div>");
        for _ in 0..siblings {
            for _ in 0..512 {
                source.push_str("<span>");
            }
            source.push_str("leaf");
            for _ in 0..512 {
                source.push_str("</span>");
            }
        }
        // A dynamic sibling prevents the single-child case from taking
        // the all-static cached-array path too.
        if siblings == 1 {
            source.push_str("{{ msg }}");
        }
        source.push_str("</div>");
        let pinned = match siblings {
            1 => include_str!("../../../../tests/_fixtures/differential/compiler/cached-static-stack/cached-1-siblings.vue.txt"),
            _ => include_str!("../../../../tests/_fixtures/differential/compiler/cached-static-stack/cached-2-siblings.vue.txt"),
        };
        assert_eq!(source.as_str(), pinned, "the original generated input stays byte-identical");
        let reference = compat(&source, &reference_surface.compat).expect("deep compatibility map");
        (siblings, source, reference)
    });
    std::thread::Builder::new()
        .stack_size(256 * 1024)
        .spawn(move || {
            let surface = surfaces()
                .into_iter()
                .find(|surface| surface.compat.inline)
                .expect("the setup-inline surface records cached trees");
            // Single cached children and cached sibling arrays share the link walk.
            for (siblings, source, reference) in cases {
                let (code, map) = recorded(&source, &surface).expect("deep recorded tree");
                assert_eq!(code.matches("_cache[").count(), 2);
                assert_eq!(
                    code.matches("[...(_cache[").count(),
                    usize::from(siblings == 2)
                );
                assert_eq!(code.matches("\"span\"").count(), siblings * 512);
                assert_eq!(
                    (code, map),
                    reference,
                    "whole module and map remain identical"
                );
            }
        })
        .expect("spawn small-stack recorder")
        .join()
        .expect("deep cached recording must finish without aborting");
}

#[test]
fn recorded_links_rebuild_the_compatibility_map_for_the_dom_batteries() {
    let cases: Vec<(&str, &str)> = DOM_BATTERY
        .iter()
        .chain(MODEL_BATTERY)
        .chain(OUTLET_BATTERY)
        .copied()
        .collect();
    assert_eq!((cases.len(), assert_recorded_maps(&cases)), (242, 946));
}

#[test]
fn recorded_links_keep_cached_values_and_directive_arguments_at_their_tokens() {
    let cases = [
        ("cached-text-null", "<div><span>null</span></div>"),
        ("cached-quoted-text", "<div><span>\"null\"</span></div>"),
        (
            "cached-constant-bind",
            "<svg><path :fill=\"'none'\" /></svg>",
        ),
        (
            "cached-constant-bind-array",
            "<svg><path :fill=\"'none'\" /><path :fill=\"'red'\" /></svg>",
        ),
        (
            "spaced-wrapper-key",
            "<template v-for=\"item in items\" :key = \"item.id\"><span>{{ item.label }}</span></template>",
        ),
        (
            "slot-name-in-prefix",
            "<Child><template v-slot:slot>hello</template></Child>",
        ),
        (
            "slot-letter-in-prefix",
            "<Child><template v-slot:v>hello</template></Child>",
        ),
    ];
    assert_eq!(assert_recorded_maps(&cases), cases.len() * surfaces().len());
}

#[test]
fn recorded_cached_text_runs_keep_the_compatibility_maps() {
    let surface = surfaces()
        .into_iter()
        .find(|surface| surface.compat.inline)
        .expect("the setup-inline surface records cached trees");
    let cases = [
        (
            "cached-child-text-run",
            "<svg><g title=\"abc\">a<![CDATA[b]]>c</g>{{ msg }}</svg>",
            0,
        ),
        (
            "cached-array-text-runs",
            "<svg><g>a<![CDATA[b]]>c</g><g>x<![CDATA[y]]>z</g></svg>",
            1,
        ),
        (
            "cached-escaped-text-run",
            r#"<svg><g>é<![CDATA["\]]>終</g>{{ msg }}</svg>"#,
            0,
        ),
        (
            "cached-text-run-empty-sections",
            "<svg><g><![CDATA[]]>a<![CDATA[]]>b<![CDATA[]]></g>{{ msg }}</svg>",
            0,
        ),
    ];
    for (name, source, arrays) in cases {
        let reference = compat(source, &surface.compat).expect("compatibility cached text run");
        let actual = recorded(source, &surface).expect("recorded cached text run");
        assert_eq!(actual.0.matches("_cache[").count(), 2, "{name}");
        assert_eq!(actual.0.matches("[...(_cache[").count(), arrays, "{name}");
        assert_eq!(actual, reference, "{name}: whole module and map");
    }
}

#[test]
fn recorded_links_rebuild_the_compatibility_map_for_the_construct_matrix() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../tests/fixtures/davinci-matrix");
    let mut files: Vec<(std::string::String, std::string::String)> = std::fs::read_dir(&root)
        .expect("matrix directory")
        .map(|entry| entry.expect("matrix entry").path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "vue"))
        .map(|path| {
            let text = std::fs::read_to_string(&path).expect("matrix file");
            let name = path
                .file_stem()
                .expect("stem")
                .to_string_lossy()
                .into_owned();
            (name, template_content(&text))
        })
        .collect();
    files.sort();
    let cases: Vec<(&str, &str)> = files
        .iter()
        .map(|(name, source)| (name.as_str(), source.as_str()))
        .collect();
    // The rest are constructs one lane refuses or spells differently; a
    // source-map request already takes the compatibility module for those.
    assert_eq!((cases.len(), assert_recorded_maps(&cases)), (90, 336));
}

/// The text between the outer `<template>` tags.
fn template_content(text: &str) -> std::string::String {
    let open = text.find("<template>").expect("template open") + "<template>".len();
    let close = text.rfind("</template>").expect("template close");
    text.get(open..close).expect("template slice").to_owned()
}

/// The two maps' segments side by side, from the first one that differs.
fn segment_diff(compat: &str, recorded: &str, code: &str, source: &str) -> std::string::String {
    let (compat, recorded) = (
        segments(compat, code, source),
        segments(recorded, code, source),
    );
    let first = compat
        .iter()
        .zip(&recorded)
        .position(|(a, b)| a != b)
        .unwrap_or(compat.len().min(recorded.len()));
    let window = |rows: &[std::string::String]| {
        rows.iter()
            .skip(first)
            .take(6)
            .cloned()
            .collect::<Vec<_>>()
            .join(" | ")
    };
    format!(
        "  compat   ({}): {}\n  recorded ({}): {}",
        compat.len(),
        window(&compat),
        recorded.len(),
        window(&recorded)
    )
}

/// A v3 map's segments as `generated-text <- authored-text [name]`.
fn segments(map: &str, code: &str, source: &str) -> Vec<std::string::String> {
    let map: serde_json::Value = serde_json::from_str(map).expect("map JSON");
    let names: Vec<&str> = map["names"]
        .as_array()
        .map(|names| names.iter().filter_map(|name| name.as_str()).collect())
        .unwrap_or_default();
    let line_starts = |text: &str| {
        std::iter::once(0)
            .chain(text.match_indices('\n').map(|(at, _)| at + 1))
            .collect::<Vec<_>>()
    };
    let (code_lines, source_lines) = (line_starts(code), line_starts(source));
    let mut rows = Vec::new();
    let mut state = [0i64; 4];
    for (line, groups) in map["mappings"]
        .as_str()
        .unwrap_or_default()
        .split(';')
        .enumerate()
    {
        let mut column = 0i64;
        for group in groups.split(',').filter(|group| !group.is_empty()) {
            let fields = vlq(group);
            column += fields[0];
            for (slot, delta) in state.iter_mut().zip(fields.iter().skip(1)) {
                *slot += delta;
            }
            let at = code_lines[line] + column as usize;
            let from = source_lines[state[1] as usize] + state[2] as usize;
            let name = (fields.len() > 4).then(|| names[state[3] as usize]);
            let generated: std::string::String =
                code.get(at..).unwrap_or("?").chars().take(12).collect();
            let authored: std::string::String =
                source.get(from..).unwrap_or("?").chars().take(12).collect();
            rows.push(format!(
                "{at}:{generated:?}<-{from}:{authored:?}{}",
                name.map(|n| format!(" [{n}]")).unwrap_or_default()
            ));
        }
    }
    rows
}

fn vlq(group: &str) -> Vec<i64> {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut values = Vec::new();
    let (mut value, mut shift) = (0i64, 0);
    for byte in group.bytes() {
        let digit = ALPHABET.iter().position(|b| *b == byte).expect("base64") as i64;
        value += (digit & 31) << shift;
        if digit & 32 != 0 {
            shift += 5;
        } else {
            values.push(if value & 1 == 1 {
                -(value >> 1)
            } else {
                value >> 1
            });
            (value, shift) = (0, 0);
        }
    }
    values
}
