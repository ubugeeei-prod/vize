//! Original parser import metadata is module-wide; observed binding rows stay authored.

use vize_ir_l1::container::{Vue, vue::DescriptorOptions};
use vize_ir_l1::embed::{
    EmbedSource,
    syntax::{ProgramOptions, parse_program_once},
};
use vize_ir_l1::markup::SurfaceParseOptions;
use vize_ir_l2::framework::vue::{ReactiveSource, SetupAnalysis, SetupBindingKind, SetupObserver};
use vize_ir_l2::lang::js::{L2IrProducer, ProgramInput, ProgramScope};
use vize_shared_lib::{
    Allocator, String,
    config::{VueDialect, VueVersion},
    cstr,
};

fn observe(source: &str) -> Result<(String, u32, SetupAnalysis), String> {
    let arena = Allocator::default();
    let descriptor = Vue.observe_descriptor(
        &arena,
        source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    );
    let selected = descriptor
        .admitted()
        .map_err(|error| cstr!("descriptor: {error:?}"))?;
    let script = selected.setup().ok_or_else(|| cstr!("setup script"))?;
    let block = script.block();
    let syntax = parse_program_once(
        &arena,
        EmbedSource::authored(source, block.span()).map_err(|error| cstr!("source: {error:?}"))?,
        ProgramOptions::module(script.lang()),
    );
    let original = syntax
        .admitted_program()
        .ok_or_else(|| cstr!("original Program"))?;
    let mut producer = L2IrProducer::new(&arena, descriptor.source())
        .map_err(|error| cstr!("producer: {error:?}"))?;
    let mut observer = SetupObserver::new();
    producer
        .program_observed(
            ProgramInput::checked(original, block, script.container_index())
                .map_err(|error| cstr!("input: {error:?}"))?,
            ProgramScope::Nested,
            &mut observer,
        )
        .map_err(|error| cstr!("walk: {error:?}"))?;
    let facts = observer
        .finish()
        .map_err(|error| cstr!("facts: {error:?}"))?;
    let content = block.source();
    Ok((content.into(), block.span().start, facts))
}

#[test]
fn every_vue_call_family_is_classified_before_or_after_its_import() -> Result<(), String> {
    use SetupBindingKind::{SetupConst, SetupReactiveConst, SetupRef};
    let imports = "import { ref as r, shallowRef as s, computed as c, toRef as t, customRef as u, useTemplateRef as el, reactive as state } from 'vue';";
    let declarations = "const count=r(0); const shallow=s(0); const derived=c(factory); const property=t(input,'x'); const custom=u(factory); const element=el('node'); const model=state({x:1});";
    let expected_calls = [
        ("count", SetupRef, Some(ReactiveSource::Ref)),
        ("shallow", SetupRef, Some(ReactiveSource::ShallowRef)),
        ("derived", SetupRef, Some(ReactiveSource::Computed)),
        ("property", SetupRef, Some(ReactiveSource::ToRef)),
        ("custom", SetupRef, Some(ReactiveSource::CustomRef)),
        ("element", SetupRef, Some(ReactiveSource::TemplateRef)),
        ("model", SetupReactiveConst, Some(ReactiveSource::Reactive)),
    ];
    let expected_imports =
        ["r", "s", "c", "t", "u", "el", "state"].map(|name| (name, SetupConst, None));
    for forward in [false, true] {
        let body = if forward {
            format!("{declarations}{imports}")
        } else {
            format!("{imports}{declarations}")
        };
        let source = format!("<!-- 日本🌸 --><script setup>{body}</script>");
        let (content, base, facts) = observe(&source)?;
        let actual = facts
            .bindings()
            .iter()
            .map(|row| {
                let start =
                    usize::try_from(row.name.start - base).map_err(|e| cstr!("offset: {e}"))?;
                let end = usize::try_from(row.name.end - base).map_err(|e| cstr!("offset: {e}"))?;
                Ok((
                    content.get(start..end).ok_or_else(|| cstr!("span"))?,
                    row.kind,
                    row.source,
                ))
            })
            .collect::<Result<Vec<_>, String>>()?;
        let expected = if forward {
            expected_calls
                .into_iter()
                .chain(expected_imports)
                .collect::<Vec<_>>()
        } else {
            expected_imports
                .into_iter()
                .chain(expected_calls)
                .collect::<Vec<_>>()
        };
        assert_eq!(actual, expected);
    }
    Ok(())
}

#[test]
fn type_default_namespace_and_foreign_imports_do_not_become_named_vue_calls() -> Result<(), String>
{
    let source = "<script setup lang='ts'>const typed=typeRef(0); const foreign=foreignRef(0); const defaulted=defaultRef(0); const member=Vue.ref(0); let mutable=r(0); import type { ref as typeRef } from 'vue'; import { ref as foreignRef } from './store'; import defaultRef, * as Vue from 'vue'; import { ref as r } from 'vue';</script>";
    let (content, base, facts) = observe(source)?;
    use SetupBindingKind::{SetupConst, SetupLet, SetupMaybeRef};
    let actual = facts
        .bindings()
        .iter()
        .map(|row| {
            let start = usize::try_from(row.name.start - base).map_err(|e| cstr!("offset: {e}"))?;
            let end = usize::try_from(row.name.end - base).map_err(|e| cstr!("offset: {e}"))?;
            Ok((
                content.get(start..end).ok_or_else(|| cstr!("span"))?,
                row.kind,
                row.source,
            ))
        })
        .collect::<Result<Vec<_>, String>>()?;
    assert_eq!(
        actual,
        [
            ("typed", SetupMaybeRef, None),
            ("foreign", SetupMaybeRef, None),
            ("defaulted", SetupMaybeRef, None),
            ("member", SetupMaybeRef, None),
            ("mutable", SetupLet, None),
            ("foreignRef", SetupMaybeRef, None),
            ("defaultRef", SetupConst, None),
            ("Vue", SetupConst, None),
            ("r", SetupConst, None)
        ]
    );
    Ok(())
}

#[test]
fn hoisted_escaped_import_atoms_keep_authored_binding_spans() -> Result<(), String> {
    let import = r"import { 'r\u0065f' as \u0072 } from 'v\u0075e';";
    let declaration = r"const \u0063ount = r(0);";
    use SetupBindingKind::{SetupConst, SetupRef};
    for forward in [false, true] {
        let body = if forward {
            format!("{declaration}{import}")
        } else {
            format!("{import}{declaration}")
        };
        let source = format!("<!-- 日本🌸 --><script setup>{body}</script>");
        let (content, base, facts) = observe(&source)?;
        assert!(base > 0);
        let actual = facts
            .bindings()
            .iter()
            .map(|row| {
                let start = usize::try_from(row.name.start - base)
                    .map_err(|error| cstr!("offset: {error}"))?;
                let end = usize::try_from(row.name.end - base)
                    .map_err(|error| cstr!("offset: {error}"))?;
                Ok((
                    content.get(start..end).ok_or_else(|| cstr!("span"))?,
                    row.kind,
                    row.source,
                ))
            })
            .collect::<Result<Vec<_>, String>>()?;
        let call = (r"\u0063ount", SetupRef, Some(ReactiveSource::Ref));
        let imported = (r"\u0072", SetupConst, None);
        assert_eq!(
            actual,
            if forward {
                [call, imported]
            } else {
                [imported, call]
            }
        );
    }
    Ok(())
}
