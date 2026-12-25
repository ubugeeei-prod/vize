use super::NoDupeKeysModuleScript;
use crate::script::{
    NoDupeKeys, ScriptLintResult, ScriptRule, SetupDupeKeys, SfcScriptContext, script_source_type,
};
use oxc_allocator::Allocator;
use oxc_parser::Parser;

fn collisions(setup: &str, module: Option<&str>) -> Vec<vize_shared_lib::CompactString> {
    let setup_alloc = Allocator::default();
    let module_alloc = Allocator::default();
    let parsed = Parser::new(&setup_alloc, setup, script_source_type()).parse();
    assert!(parsed.diagnostics.is_empty());
    let sibling =
        module.map(|source| Parser::new(&module_alloc, source, script_source_type()).parse());
    let module = sibling
        .as_ref()
        .map_or(NoDupeKeysModuleScript::Absent, |parsed| {
            assert!(parsed.diagnostics.is_empty());
            NoDupeKeysModuleScript::Parsed {
                program: &parsed.program,
                offset: 0,
            }
        });
    let mut result = ScriptLintResult::default();
    NoDupeKeys.check_setup_with_module(
        &parsed.program,
        setup,
        0,
        module,
        Default::default(),
        &mut result,
    );
    result
        .diagnostics
        .into_iter()
        .map(|diagnostic| diagnostic.message)
        .collect()
}

#[test]
fn local_inheritance_and_declaration_merging_keep_one_prop_namespace() {
    for (setup, module) in [
        (
            "interface Base { foo: string }; interface Props extends Base {}; defineProps<Props>(); const foo = 1;",
            None,
        ),
        (
            "defineProps<Props>(); const foo = 1;",
            Some("export interface Base { foo: string }; export interface Props extends Base {}"),
        ),
        (
            "interface Base { foo: string }; interface Props extends Base { foo: string }; defineProps<Props>(); const foo = 1;",
            None,
        ),
        (
            "interface Props { foo: string }; interface Props { bar: string }; defineProps<Props>(); const foo = 1, bar = 2;",
            None,
        ),
    ] {
        let actual = collisions(setup, module);
        assert_eq!(
            actual
                .iter()
                .filter(|message| message.as_str() == "Duplicated key 'foo'")
                .count(),
            1
        );
        if setup.contains("const foo = 1, bar = 2") {
            assert_eq!(actual.len(), 2);
        } else {
            assert_eq!(actual.len(), 1);
        }
    }
}

#[test]
fn closer_type_and_runtime_owners_prevent_sibling_fallback() {
    for setup in [
        "class Props {}; defineProps<Props>(); const foo = 1;",
        "function declarations() {}; defineProps(declarations); const foo = 1;",
        "class declarations {}; defineProps(declarations); const foo = 1;",
        "if (true) { var declarations = external }; defineProps(declarations); const foo = 1;",
    ] {
        assert!(collisions(setup, Some("export interface Props { foo: string }; export const declarations = {foo: String};")).is_empty(), "{setup}");
    }
}

#[test]
fn setup_extension_keeps_every_legacy_options_diagnostic_field() {
    let source = "export default { props: ['foo'], data() { return {foo: 1} } }";
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, source, script_source_type()).parse();
    let mut before = ScriptLintResult::default();
    let mut after = ScriptLintResult::default();
    NoDupeKeys.check_program(&parsed.program, source, 37, &mut before);
    NoDupeKeys.check_program_with_sfc(
        &parsed.program,
        source,
        37,
        SfcScriptContext {
            is_sfc: true,
            is_script_setup: true,
            sole_script_block: true,
            ..Default::default()
        },
        &mut after,
    );
    assert_eq!(before.error_count, 1);
    assert_eq!(format!("{before:?}"), format!("{after:?}"));
}

#[test]
fn models_and_only_same_prop_derivations_share_the_setup_namespace() {
    let setup = r#"
const props = defineProps<{
  modelValue?: string
  open?: boolean
  value: number
  fallback: number
  label: string
}>()
const model = defineModel<string>()
const isOpen = defineModel<boolean>("open")
const value = props.fallback
const label = "Name"
"#;
    let actual = collisions(setup, None);
    assert_eq!(
        actual,
        [
            "Duplicated key 'modelValue'",
            "Duplicated key 'open'",
            "Duplicated key 'value'",
            "Duplicated key 'label'",
        ]
    );

    assert_eq!(
        collisions(
            "const isOpen = defineModel<boolean>('open'); function open() {}",
            None,
        ),
        ["Duplicated key 'open'"]
    );
    assert!(
        collisions(
            "const open = defineModel<boolean>('open'); const modelValue = defineModel<string>();",
            None,
        )
        .is_empty()
    );
    assert!(
        collisions(
            "const props = defineProps<{foo: string}>(); defineModel('bar'); const bar = props.foo;",
            None,
        )
        .is_empty()
    );
    assert!(
        collisions(
            "const props = defineProps<{value: number}>(); const value = props.value;",
            None,
        )
        .is_empty()
    );
    assert!(
        collisions(
            "const props = defineProps<{id: string; locale: string}>(); const { id } = useField(props); const locale = computed(() => props.locale);",
            None,
        )
        .is_empty()
    );
    assert!(
        collisions(
            "const props = defineProps<{id: string; locale: string}>(); const { id } = props; const { locale } = toRefs(props);",
            None,
        )
        .is_empty()
    );
    assert_eq!(
        collisions(
            "const props = defineProps<{id: string; locale: string}>(); const { locale: id } = props; const { id: locale } = toRefs(props);",
            None,
        ),
        ["Duplicated key 'id'", "Duplicated key 'locale'"]
    );
    assert!(
        collisions(
            "const { targetId: explicitTargetId = undefined } = defineProps<{targetId?: string}>(); const targetId = computed(() => explicitTargetId);",
            None,
        )
        .is_empty()
    );
}

#[test]
fn bindings_derived_from_props_or_the_model_are_not_duplicates() {
    let setup = r#"import { computed, ref, toRef } from "vue";
const props = defineProps<{ foo: string; bar: string; label: string; size: number }>();
const model = defineModel<boolean>("open");
const key = "bar";
const foo = toRef(props, key);
const label = ref(props.size);
const open = computed(() => model.value);
const bar = "x";"#;
    assert_eq!(collisions(setup, None), ["Duplicated key 'bar'"]);

    let rest = r#"const props = defineProps<{ id: string; label: string }>();
const model = defineModel<string>();
const { modelValue, ...others } = props as { modelValue?: string; id: string; label: string };"#;
    assert!(collisions(rest, None).is_empty());
}

#[test]
fn a_direct_alias_of_another_prop_is_still_a_duplicate() {
    let setup = r#"import { toRef, toRefs } from "vue";
const props = defineProps<{ a: string; b: string; c: string; d: string; e: string }>();
const a = props.b;
const b = toRef(props, "c");
const { e: c } = props;
const { a: d } = toRefs(props);
const e = props.e;"#;
    assert_eq!(
        collisions(setup, None),
        [
            "Duplicated key 'a'",
            "Duplicated key 'b'",
            "Duplicated key 'c'",
            "Duplicated key 'd'"
        ]
    );
}

/// eslint-plugin-vue reports a model key once: on the binding when the
/// binding repeats it, otherwise on the model name or call.
#[test]
fn a_model_named_like_its_colliding_binding_is_reported_once() {
    let spans = |declaration: &str| {
        let setup = format!(
            "interface Props {{ modelValue: boolean; title?: string }}\nconst props = defineProps<Props>()\n{declaration}\n"
        );
        let allocator = Allocator::default();
        let parsed = Parser::new(&allocator, &setup, script_source_type()).parse();
        let mut result = ScriptLintResult::default();
        NoDupeKeys.check_setup_with_module(
            &parsed.program,
            &setup,
            0,
            NoDupeKeysModuleScript::Absent,
            Default::default(),
            &mut result,
        );
        let at = setup.find(declaration).unwrap_or_default() as u32;
        result
            .diagnostics
            .into_iter()
            .map(|diagnostic| (diagnostic.start - at, diagnostic.end - at))
            .collect::<Vec<_>>()
    };

    for (declaration, expected) in [
        ("const modelValue = defineModel<boolean>()", (6, 41)),
        ("const open = defineModel<boolean>()", (13, 35)),
        ("const title = defineModel<string>('title')", (6, 42)),
        ("const open = defineModel<string>('title')", (33, 40)),
    ] {
        assert_eq!(spans(declaration), [expected], "{declaration}");
    }
}
