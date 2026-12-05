//! Layout/query-only child overlay; never used as production cost evidence.
mod cases;
mod fields;
use crate::markup::{LintInput, MarkupRuleRequirements, RankedMarkupRule};
use cases::Operation;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    fs::File,
    io::{BufWriter, Write},
    mem::{align_of, offset_of, size_of},
    path::Path,
};
use vize_l0::Allocator;
use vize_l1::markup::{Element, SurfaceChild};

fn ptr(found: Option<&Element<'_>>) -> Option<*const ()> {
    found.map(|element| std::ptr::from_ref(element).cast())
}
fn element_start(source: &str, found: Option<&Element<'_>>) -> Option<u32> {
    found.map(|element| super::super::surface::offset_in(source, element.open.lt_name.text))
}
fn key(children: &[SurfaceChild<'_>]) -> (usize, usize) {
    (children.as_ptr() as usize, children.len())
}
fn sibling_id(
    found: Option<(&[SurfaceChild<'_>], bool)>,
    ids: &HashMap<(usize, usize), usize>,
) -> Option<(usize, bool)> {
    found.map(|(children, pre)| {
        (
            *ids.get(&key(children))
                .expect("recorded whole sibling list"),
            pre,
        )
    })
}
fn child_record(source: &str, child: &SurfaceChild<'_>) -> Value {
    let kind = match child {
        SurfaceChild::Element(_) => "element",
        SurfaceChild::Interpolation(_) => "interpolation",
        SurfaceChild::Text(_) => "text",
        SurfaceChild::Comment(_) => "comment",
        SurfaceChild::Cdata(_) => "cdata",
        SurfaceChild::ProcessingInstruction(_) => "processing-instruction",
        SurfaceChild::Unexpected(_) => "unexpected",
    };
    json!({"kind":kind,"start":super::super::surface::child_start(source, child)})
}
fn put(output: &mut impl Write, value: &impl serde::Serialize) {
    serde_json::to_writer(output, value).expect("complete streamed query value");
}
fn observe(case: cases::Case, output: &mut impl Write) -> bool {
    let arena = Allocator::new();
    let source = case.source();
    let input = if case.dom {
        LintInput::lower_in_dom(&arena, &source)
    } else {
        LintInput::lower(&arena, &source)
    };
    let markup = input.markup();
    let normal = input.surface();
    let authored = markup.authored.unwrap_or(normal);
    let repair = markup
        .authored
        .is_some_and(|tree| !std::ptr::eq(tree, normal));
    let mut pending = vec![normal.children.as_slice()];
    let mut ids = HashMap::new();
    let mut levels = Vec::new();
    while let Some(children) = pending.pop() {
        if children.is_empty() {
            continue;
        }
        assert!(ids.insert(key(children), levels.len()).is_none());
        levels.push(json!(
            children
                .iter()
                .map(|child| child_record(&source, child))
                .collect::<Vec<_>>()
        ));
        for child in children.iter().rev() {
            if let SurfaceChild::Element(element) = child {
                pending.push(element.children.as_slice());
            }
        }
    }
    write!(output, "{{\"case_id\":{},\"source\":{},\"parser_errors\":{},\"authored_repair\":{},\"index_admitted\":{},\"levels\":{},\"answers\":[", json!(case.id), json!(source), input.surface_errors().len(), repair, markup.surface_index.is_some(), json!(levels)).expect("case header");
    let mut positives = 0;
    let mut matches = true;
    for start in 0..=u32::try_from(source.len()).expect("bounded fixture") + 1 {
        let actual = markup.surface_element_at(start);
        let reference = super::super::surface::element_at(normal, start);
        let siblings = sibling_id(markup.surface_siblings_at(start), &ids);
        let expected_siblings = sibling_id(
            super::super::surface::siblings_with_pre(normal, start),
            &ids,
        );
        let frozen = markup.frozen_at(start);
        let expected_frozen = super::super::surface::element_with_v_pre_at(authored, start)
            .is_some_and(|(_, frozen)| frozen);
        if actual.is_some() {
            positives += 1;
        }
        if start != 0 {
            output.write_all(b",").expect("answer separator");
        }
        put(
            output,
            &json!({"offset":start,"element":element_start(&source, actual),"reference_element":element_start(&source, reference),"siblings":siblings,"reference_siblings":expected_siblings,"frozen":frozen,"reference_frozen":expected_frozen}),
        );
        matches &= ptr(actual) == ptr(reference)
            && siblings == expected_siblings
            && frozen == expected_frozen;
    }
    write!(output, "],\"positive_elements\":{positives}}}").expect("complete case");
    output
        .flush()
        .expect("retain complete case before admission assertions");
    matches
        && (case.rows == 0 || positives > 0)
        && (case.id != "index-template-error" || !input.surface_errors().is_empty())
        && (!case.dom || repair)
}

#[test]
#[ignore = "explicit observer-only layout and complete index query capture"]
fn complete_index_and_layout() {
    let layout = json!({"schema":1,"observer":"ordinary-markup-abi-private","pointer_bits":usize::BITS,
        "layout":{
            "requirements":{"bytes":size_of::<MarkupRuleRequirements>(),"align":align_of::<MarkupRuleRequirements>(),"offsets":[offset_of!(MarkupRuleRequirements, original_element_syntax),offset_of!(MarkupRuleRequirements, original_jsx_template_phase),offset_of!(MarkupRuleRequirements, original_listener_syntax)]},
            "ranked":{"bytes":size_of::<RankedMarkupRule<'_>>(),"align":align_of::<RankedMarkupRule<'_>>()},
            "indexed":{"bytes":size_of::<super::IndexedElement<'_>>(),"align":align_of::<super::IndexedElement<'_>>(),"offsets":[offset_of!(super::IndexedElement<'_>, start),offset_of!(super::IndexedElement<'_>, element),offset_of!(super::IndexedElement<'_>, siblings),offset_of!(super::IndexedElement<'_>, in_pre),offset_of!(super::IndexedElement<'_>, frozen)]},
            "level":{"bytes":size_of::<super::Level<'_>>(),"align":align_of::<super::Level<'_>>(),"offsets":[offset_of!(super::Level<'_>, children),offset_of!(super::Level<'_>, next),offset_of!(super::Level<'_>, after),offset_of!(super::Level<'_>, before),offset_of!(super::Level<'_>, in_pre),offset_of!(super::Level<'_>, frozen)]}},
        "requirements_fields":fields::capture(),"cost_evidence":false});
    let directory = std::env::var_os("ORDINARY_ABI_PRIVATE_DIR")
        .expect("explicit existing empty capture directory");
    let directory = Path::new(&directory);
    assert!(
        directory.is_dir()
            && std::fs::read_dir(directory)
                .expect("empty capture")
                .next()
                .is_none()
    );
    let mut output = BufWriter::new(
        File::create_new(directory.join("private-query.json")).expect("new full query artifact"),
    );
    output.write_all(b"{\"metadata\":").expect("stream header");
    put(&mut output, &layout);
    output.write_all(b",\"cases\":[").expect("stream cases");
    let mut matches = true;
    for (index, case) in cases::CASES
        .into_iter()
        .filter(|case| case.operation == Operation::OrdinaryView)
        .enumerate()
    {
        if index != 0 {
            output.write_all(b",").expect("case separator");
        }
        matches &= observe(case, &mut output);
    }
    output.write_all(b"]}").expect("complete full capture");
    output.flush().expect("flush all complete cases");
    // A leading newline isolates exactly one compact receipt from libtest text.
    println!("\n{layout}");
    assert!(
        matches,
        "all complete private query packets and premises retained before parity assertion"
    );
}
