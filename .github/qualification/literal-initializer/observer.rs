//! Common, non-product observer copied byte-for-byte into both frozen sources.
use davinci_harness::{alloc, instruction};
use oxc_span::SourceType;
use serde_json::json;
use std::{fmt::Write, hint::black_box};
use tower_lsp::lsp_types::Url;
use vize_l0::{
    Allocator, SourceRoot,
    config::{VueDialect, VueVersion},
    line_index::LineIndex,
};
use vize_l1::{
    container::{
        Vue,
        vue::{DescriptorOptions, ScriptRole},
    },
    embed::authored_program::AuthoredProgram,
};
use vize_l2::query::script::assignments::{LiteralAssignments, Row};
use vize_maestro::{
    document::DocumentStore,
    source_project::{
        SourceSnapshotCache,
        literal_products::{LiteralEditorProducts, LiteralProductError},
    },
};

#[global_allocator]
static ALLOCATOR: alloc::CountingAllocator = alloc::CountingAllocator::mimalloc();

const COUNTS: [usize; 7] = [0, 1, 4, 8, 9, 16, 64];

struct Fixture {
    id: String,
    source: String,
    count: usize,
    mixed: bool,
    role: Option<ScriptRole>,
}

#[derive(Debug)]
enum Packet {
    Direct { rows: Vec<Row>, complete: bool },
    Editor(Result<LiteralEditorProducts, LiteralProductError>),
}

fn script(count: usize, mixed: bool, mismatches: bool) -> String {
    let mut text = String::new();
    if mixed {
        text.push_str("import type { Other } from './unresolved';\r\n");
    }
    for index in 0..count {
        let (annotation, literal) = if mismatches {
            [("number", "true"), ("string", "0x2a"), ("boolean", "'🧪'")][index % 3]
        } else {
            let annotations = ["boolean", "number", "string"];
            let literals = ["false", "0x2a", "'🧪'"];
            (annotations[(index / 3) % 3], literals[index % 3])
        };
        writeln!(text, "let 雪{index}: {annotation} = {literal};").unwrap();
        if mixed && index % 4 == 0 {
            writeln!(text, "const outside{index} = <Panel />;").unwrap();
        }
    }
    text
}

fn fixtures() -> Vec<Fixture> {
    let mut fixtures = Vec::new();
    for count in COUNTS {
        for mixed in [false, true] {
            fixtures.push(Fixture {
                id: format!(
                    "direct-{}-{count}",
                    if mixed { "mixed" } else { "supported" }
                ),
                source: script(count, mixed, false),
                count,
                mixed,
                role: None,
            });
        }
    }
    for count in [1, 9, 64] {
        for (name, role, attribute) in [
            ("ordinary", ScriptRole::Ordinary, ""),
            ("setup", ScriptRole::Setup, " setup"),
        ] {
            fixtures.push(Fixture {
                id: format!("editor-{name}-{count}"),
                source: format!(
                    "\r\n<script{attribute} lang=ts>\r\n{}</script>\r\n",
                    script(count, false, true)
                ),
                count,
                mixed: false,
                role: Some(role),
            });
        }
    }
    assert_eq!(fixtures.len(), 20);
    fixtures
}

fn direct(original: &AuthoredProgram<'_>) -> Packet {
    let query = LiteralAssignments::new(black_box(original)).unwrap();
    let rows = query.prove();
    let checked = query.check(&rows).unwrap();
    let complete = black_box(checked.is_complete());
    black_box(checked.assignments().count());
    Packet::Direct { rows, complete }
}

fn editor(fixture: &Fixture, role: ScriptRole) -> Packet {
    let documents = DocumentStore::new();
    let uri = Url::parse("file:///OriginalLiteralProducts.vue").unwrap();
    documents.open(uri.clone(), fixture.source.clone(), 31, "vue".into());
    let cache = SourceSnapshotCache::default();
    let snapshot = cache.capture(&documents, &uri).unwrap();
    let arena = Allocator::new();
    let owner = Vue.observe_descriptor(
        &arena,
        snapshot.source(),
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: Default::default(),
        },
    );
    let at = LineIndex::new(&fixture.source).position(fixture.source.find("雪0").unwrap());
    let hover = tower_lsp::lsp_types::Position::new(at.line, at.character);
    Packet::Editor(
        snapshot
            .prepare_literal_products(&documents, &owner, role)
            .and_then(|prepared| prepared.publish(&documents, Some(hover))),
    )
}

fn check(fixture: &Fixture, packet: &Packet) {
    match packet {
        Packet::Direct { rows, complete } => {
            let outside = if fixture.mixed {
                1 + fixture.count.div_ceil(4)
            } else {
                0
            };
            assert_eq!(rows.len(), fixture.count + outside);
            assert_eq!(
                rows.iter()
                    .filter(|row| matches!(row, Row::Assignment(_)))
                    .count(),
                fixture.count
            );
            assert_eq!(*complete, !fixture.mixed);
        }
        Packet::Editor(result) => {
            let value = result
                .as_ref()
                .expect("genuine original literal request succeeds");
            assert_eq!(value.version, 31);
            assert_eq!(value.outside, 0);
            assert_eq!(value.type_errors.len(), fixture.count);
            assert_eq!(value.prefer_const.as_ref().unwrap().len(), fixture.count);
            assert!(value.binding_hover.is_some());
        }
    }
}

fn observe(
    fixture: &Fixture,
    root_source: &str,
    instructions: bool,
    operation: impl FnOnce() -> Packet,
) {
    if instructions {
        instruction::record(&fixture.id, &fixture.id, "original-literal-product");
        let packet = instruction::measure(&fixture.id, operation);
        check(fixture, &packet);
        println!(
            "{}",
            json!({"id":fixture.id,"source":root_source,"packet":format!("{packet:?}")})
        );
    } else {
        let before = alloc::stats();
        let (packet, measured) = alloc::measure_returning(operation);
        let measured = measured.expect("the actual counting mimalloc is installed");
        let after = alloc::stats();
        let retained = after
            .live_bytes
            .checked_sub(before.live_bytes)
            .expect("returned packet cannot discard preexisting storage");
        if fixture.count == 0 && !fixture.mixed {
            assert_eq!(
                (measured.calls, measured.peak_bytes_over_start, retained),
                (0, 0, 0)
            );
        } else {
            assert!(measured.calls > 0 && measured.peak_bytes_over_start > 0 && retained > 0);
        }
        check(fixture, &packet);
        println!(
            "{}",
            json!({"id":fixture.id,"source":root_source,"packet":format!("{packet:?}"),"allocationCalls":measured.calls,"peakBytes":measured.peak_bytes_over_start,"retainedBytes":retained})
        );
    }
}

fn main() {
    let args: Vec<_> = std::env::args().collect();
    assert_eq!(args.len(), 2);
    assert!(matches!(args[1].as_str(), "allocations" | "instructions"));
    let instructions = args[1] == "instructions";
    assert_eq!(instruction::requested(), instructions);
    alloc::mark_installed();
    instruction::initialize();
    for fixture in fixtures() {
        if let Some(role) = fixture.role {
            observe(&fixture, &fixture.source, instructions, || {
                editor(&fixture, role)
            });
        } else {
            let arena = Allocator::new();
            let source = format!("<!--🧪-->\r\n<script>{}</script>", fixture.source);
            let start = "<!--🧪-->\r\n<script>".len();
            let block = SourceRoot::new(&source)
                .unwrap()
                .block(&source[start..start + fixture.source.len()], start as u32)
                .unwrap();
            let grammar = SourceType::from_path(if fixture.mixed {
                "script.tsx"
            } else {
                "script.ts"
            })
            .unwrap();
            let original = AuthoredProgram::parse(&arena, block, grammar);
            observe(&fixture, &source, instructions, || direct(&original));
        }
    }
}
