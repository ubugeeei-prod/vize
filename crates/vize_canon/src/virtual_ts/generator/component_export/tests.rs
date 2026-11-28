use super::{ComponentNames, default_export, generic::slot_resolver_field, public_name};
use vize_carton::String;

const SETUP: &str = "// generated setup helpers\n";

fn value_name(name: &str, setup_binding: bool, authored_script: &str) -> String {
    public_name(
        SETUP,
        String::from(name),
        "VueComponent",
        setup_binding,
        Some(authored_script),
    )
}

#[test]
fn filename_export_does_not_shadow_authored_setup_globals() {
    for (name, authored_script) in [
        ("Error", "throw new Error(message);"),
        ("Map", "const cache = new Map<string, number>();"),
    ] {
        assert_eq!(
            value_name(name, false, authored_script),
            [name, "VueComponent"].concat().as_str()
        );
    }
}

#[test]
fn filename_export_keeps_an_authored_setup_binding() {
    assert_eq!(value_name("Error", true, "const Error = 1;"), "Error");
}

#[test]
fn filename_export_fallback_avoids_authored_identifiers() {
    assert_eq!(
        value_name("Error", false, "void Error; void ErrorVueComponent;"),
        "ErrorVueComponent_"
    );
}

#[test]
fn named_export_returns_its_value_declaration() {
    let names = ComponentNames {
        value: String::from("Child"),
        type_name: String::from("ChildComponent"),
    };
    let mut output = crate::virtual_ts::TextBuf::from_text(SETUP);
    let name = default_export(&mut output, Some(&names)).expect("named export");
    assert_eq!(
        output.get(name),
        Some("export default Child as typeof Child;")
    );
    assert_eq!(
        output,
        "// generated setup helpers\ndeclare const Child: typeof __vize_component__;\nexport default Child as typeof Child;\n"
    );
    let mut batch = crate::virtual_ts::TextBuf::from_text(SETUP);
    assert_eq!(default_export(&mut batch, None), None);
    assert_eq!(
        batch,
        "// generated setup helpers\nexport default __vize_component__;\n"
    );
}

#[test]
fn owner_witness_follows_the_unchanged_metadata_before_constructor_operands() {
    use oxc_ast::ast::{BindingPattern, PropertyKey, Statement, TSSignature, TSType};
    use oxc_parser::Parser;
    use oxc_span::SourceType;
    use vize_croquis::{Analyzer, AnalyzerOptions};

    for hoist in [false, true] {
        for script in [
            "defineProps<{ label: string; optional?: number }>();",
            "defineProps<{ label: string }>(); defineEmits<{ save: [value: string] }>(); defineSlots<{ default(props: { label: string }): unknown }>();",
        ] {
            let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
            analyzer.analyze_script_setup(script);
            let output = crate::virtual_ts::generator::generate_virtual_ts_with_offsets_and_checks(
                &analyzer.finish(),
                Some(script),
                None,
                0,
                0,
                &Default::default(),
                crate::virtual_ts::types::VirtualTsGenerationOptions {
                    hoist_shared_preamble: hoist,
                    ..Default::default()
                },
            );
            let allocator = oxc_allocator::Allocator::default();
            let parsed = Parser::new(&allocator, &output.code, SourceType::tsx()).parse();
            assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
            let kind = parsed
                .program
                .body
                .iter()
                .find_map(|statement| {
                    let Statement::VariableDeclaration(declaration) = statement else {
                        return None;
                    };
                    declaration.declarations.iter().find_map(|declarator| {
                        if !matches!(&declarator.id, BindingPattern::BindingIdentifier(binding)
                        if binding.name == "__vize_component__")
                        {
                            return None;
                        }
                        declarator
                            .type_annotation
                            .as_ref()
                            .map(|annotation| &annotation.type_annotation)
                    })
                })
                .unwrap();
            let TSType::TSIntersectionType(intersection) = kind else {
                panic!("component intersection");
            };
            let [
                TSType::TSTypeLiteral(metadata),
                TSType::TSTypeLiteral(witness),
                constructor,
                options,
            ] = intersection.types.as_slice()
            else {
                panic!("metadata, owner witness, constructor, options must retain this order");
            };
            let has = |members: &[TSSignature<'_>], name: &str| {
                members.iter().any(|member| {
                matches!(member, TSSignature::TSPropertySignature(property)
                    if matches!(&property.key, PropertyKey::StaticIdentifier(key) if key.name == name))
            })
            };
            assert!(has(&metadata.members, "__vizeComponentMarker"));
            assert!(has(&metadata.members, "__vizeRawProps"));
            assert!(!has(&metadata.members, "__vizeComponentSelf"));
            assert_eq!(witness.members.len(), 1);
            assert!(has(&witness.members, "__vizeComponentSelf"));
            assert!(matches!(constructor, TSType::TSTypeReference(reference)
                if reference.type_name.get_identifier_reference().is_some_and(|name| name.name == "$ComponentConstructor")));
            assert!(matches!(options, TSType::TSTypeReference(reference)
                if reference.type_name.get_identifier_reference().is_some_and(|name| name.name == "$VueComponentOptions")));
            if script.contains("defineSlots") {
                assert!(has(&metadata.members, "__vizeSlots"));
                assert!(has(&metadata.members, "__vizeEmitProps"));
            }
        }
    }
}

#[test]
fn slot_resolver_retains_authored_defaults_instead_of_guessing_synthetic_ones() {
    for raw in [
        "T extends { id: string; } = any",
        "T = any",
        "T extends (value: string) => void = any",
        "A extends Record<string, any> = any, B = A",
        "A = any, B extends A = any",
        "const T extends Tab",
        "T = string",
        "const T extends 'a,b' = 'a,b'",
    ] {
        let plan = crate::virtual_ts::generic_parameters::GenericParameters::parse(raw);
        assert!(plan.diagnostics.is_empty(), "{raw}");
        let actual = slot_resolver_field(plan.authored(), &plan.names, true, "Props");
        assert_eq!(
            actual,
            vize_carton::cstr!(
                "__vizeResolveSlots?: <{raw}>(props: Partial<Props<{}>> & Record<string, unknown>) => $Slots<{}>; ",
                plan.names,
                plan.names
            )
        );
        assert_eq!(
            slot_resolver_field(plan.authored(), &plan.names, false, "Props"),
            ""
        );
    }
}
