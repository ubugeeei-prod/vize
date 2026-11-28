use super::*;
use vize_croquis::{Analyzer, AnalyzerOptions};

fn component_summary(script: &str) -> Croquis {
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.finish()
}

#[test]
fn new_component_helpers_avoid_each_authored_binding_kind() {
    for &name in COMPONENT_HELPERS {
        for script in [
            cstr!("type {name} = {{ authored: string }};"),
            cstr!("import type {{ Authored as {name} }} from './authored';"),
            cstr!("import {{ mine as {name} }} from './authored';"),
            cstr!("import * as {name} from './authored';"),
        ] {
            let summary = component_summary(&script);
            let _binding = bind(None, &summary);
            prepare_component_helpers(&summary, |_| false);
            let selected = component_helper(name, false);
            assert_eq!(cstr!("{selected}"), cstr!("{name}_1"), "{script}");
            assert_eq!(cstr!("{}", component_helper(name, true)), name);
            let generated = cstr!("type {name}<T> = {name}<T>; type {name}Extra = C.{name};");
            let mut rewritten = crate::virtual_ts::TextBuf::default();
            push_component_helper_text(&mut rewritten, &generated);
            assert_eq!(
                rewritten,
                cstr!("type {name}_1<T> = {name}_1<T>; type {name}Extra = C.{name};"),
                "{script}",
            );
        }
    }
}

#[test]
fn private_component_names_respect_suffixes_generics_and_projection_lifetimes() {
    let summary = component_summary(
        "type $ComponentUsageProps = string; type $ComponentUsageProps_1 = number;",
    );
    let parameters = GenericParameters::parse("$ComponentUsageProps_2");
    let _outer = bind(Some(&parameters), &summary);
    prepare_component_helpers(&summary, |name| name == "$ComponentUsageProps_3");
    assert_eq!(
        cstr!("{}", component_helper("$ComponentUsageProps", false)),
        "$ComponentUsageProps_4",
    );
    {
        let clean = component_summary("const mine = 'yes';");
        let _inner = bind(None, &clean);
        prepare_component_helpers(&clean, |_| false);
        assert!(!rewrites_component_helpers());
        assert_eq!(
            cstr!("{}", component_helper("$ComponentUsageProps", false)),
            "$ComponentUsageProps",
        );
    }
    assert_eq!(
        cstr!("{}", component_helper("$ComponentUsageProps", false)),
        "$ComponentUsageProps_4",
    );
    // Existing component helpers are outside this narrowly owned rename.
    assert_eq!(
        cstr!("{}", component_helper("$ComponentRawProps", false)),
        "$ComponentRawProps",
    );
}

#[test]
fn template_only_type_reads_reserve_private_helpers_and_their_suffixes() {
    let script = "import Child from './Child.vue'; const mine = { authored: 'yes' };";
    let template = "<Child :label=\"(mine as $ComponentUsageProps).authored\"/><Child :label=\"(mine as $ComponentUsageProps_1).authored\"/><Child :label=\"(mine as $ComponentUsageProps_2).authored\"/>";
    let allocator = vize_carton::Allocator::new();
    let (root, errors) = vize_armature::parse(&allocator, template);
    assert!(errors.is_empty(), "{errors:?}");
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();
    let reads = summary.template_expression_reads.as_ref().unwrap();
    assert!(
        !reads
            .values()
            .flatten()
            .any(|name| name == "$ComponentUsageProps")
    );
    for tree in [Some(&root), None] {
        let output = crate::virtual_ts::generate_virtual_ts(&summary, Some(script), tree, 0);
        let (aliases, casts) = component_helper_hygiene_facts(&output.code);
        assert_eq!(
            aliases,
            [
                "$AdditionalComponentProps",
                "$ComponentPublicOverloads",
                "$ComponentSourcePropKeys",
                "$ComponentUsageProps_3",
                "$ExpandedComponentUsageProps",
                "$FinitePropKeys",
                "$PublicInstanceProps",
                "$SetupPropKeys",
                "$StaticRawKeys",
            ]
        );
        assert_eq!(
            casts,
            [
                "$ComponentUsageProps",
                "$ComponentUsageProps_1",
                "$ComponentUsageProps_2"
            ]
            .into_iter()
            .map(str::to_owned)
            .collect::<std::collections::BTreeSet<_>>()
        );
    }
}

#[test]
fn unbound_names_keep_their_spelling() {
    let parameters = GenericParameters::parse("T extends string");
    let _binding = bind_names(Some(&parameters), []);
    assert_eq!(declared("Props"), "Props");
    assert_eq!(cstr!("{}", export_type("Props")), "export type Props");
    assert_eq!(
        cstr!("{}", setup_return("<T>")),
        "Awaited<ReturnType<typeof __setup<T>>>"
    );
    assert_eq!(lib("Record"), "Record");
    assert_eq!(helper("$PublicEmit", &[""]), "$PublicEmit");
    let mut ts = crate::virtual_ts::TextBuf::default();
    reexport(&mut ts, "Props");
    emit_forwarded_helpers(&mut ts);
    assert_eq!(ts, "");
}

#[test]
fn bound_names_take_fresh_spellings() {
    let parameters =
        GenericParameters::parse("Props, Props_1, Record, $PublicEmit, $NativeElement");
    let _binding = bind_names(Some(&parameters), ["Props_3"]);
    assert_eq!(declared("Props"), "Props_2");
    assert_eq!(cstr!("{}", export_type("Props")), "type Props_2");
    assert_eq!(lib("Record"), "globalThis.Record");
    assert_eq!(helper("$PublicEmit", &[""]), "$PublicEmit_1");
    assert_eq!(
        helper("$NativeElement", &["PropertyKey"]),
        "$NativeElement_1"
    );
    let mut ts = crate::virtual_ts::TextBuf::default();
    reexport(&mut ts, "Props");
    emit_forwarded_helpers(&mut ts);
    assert_eq!(
        ts,
        "export type { Props_2 as Props };\ntype $PublicEmit_1<__A0> = $PublicEmit<__A0>;\ntype $NativeElement_1<__A0 extends PropertyKey> = $NativeElement<__A0>;\n"
    );
}

#[test]
fn helper_text_qualifies_only_bound_lib_references() {
    let text = "type $A<C> = $IsAny<InstanceType<C>> extends true ? C.InstanceType : $InstanceTypes<NoInfer<C>>;\n";
    let render = || {
        let mut ts = crate::virtual_ts::TextBuf::default();
        push_lib_text(&mut ts, text);
        ts
    };
    let _unbound = bind_names(None, []);
    assert_eq!(render(), text);
    let parameters = GenericParameters::parse("InstanceType");
    let _bound = bind_names(Some(&parameters), []);
    assert_eq!(
        render(),
        "type $A<C> = $IsAny<globalThis.InstanceType<C>> extends true ? C.InstanceType : $InstanceTypes<NoInfer<C>>;\n"
    );
}

#[test]
fn bindings_restore_the_outer_projection() {
    let outer = GenericParameters::parse("Emits");
    let _outer = bind_names(Some(&outer), []);
    {
        let _inner = bind_names(None, []);
        assert_eq!(declared("Emits"), "Emits");
    }
    assert_eq!(declared("Emits"), "Emits_1");
}

#[test]
fn authored_types_keep_their_spelling() {
    // `Emits` is the SFC's own declaration; no generated alias exists to rename.
    let parameters = GenericParameters::parse("Emits, Props");
    let _binding = bind_names(Some(&parameters), ["Emits", "Props_1"]);
    assert_eq!(declared("Emits"), "Emits");
    assert_eq!(declared("Props"), "Props_2");
}
