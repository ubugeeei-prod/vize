#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
use crate::virtual_ts::{
    VirtualTsGenerationOptions, VirtualTsOptions, generate_virtual_ts_with_offsets_and_checks,
    helpers::SHARED_PREAMBLE_DTS,
};
use vize_semantic::{Analyzer, AnalyzerOptions};

fn generate_template_code(
    script: &str,
    template: &str,
    hoist_shared_preamble: bool,
) -> std::string::String {
    generate_template_code_with(script, template, hoist_shared_preamble, false)
}

fn generate_template_code_with(
    script: &str,
    template: &str,
    hoist_shared_preamble: bool,
    local_template_ref_unwrap: bool,
) -> std::string::String {
    let allocator = vize_carton::Allocator::new();
    let (root, _) = vize_parser::parse(&allocator, template);

    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();

    generate_virtual_ts_with_offsets_and_checks(
        &summary,
        Some(script),
        Some(&root),
        0,
        0,
        &VirtualTsOptions::default(),
        VirtualTsGenerationOptions {
            hoist_shared_preamble,
            local_template_ref_unwrap,
            ..Default::default()
        },
    )
    .code
    .into()
}

fn exact_line_count(source: &str, expected: &str) -> usize {
    source.lines().filter(|line| *line == expected).count()
}

#[test]
fn authored_namespace_text_does_not_import_shared_helpers_in_embedded_output() {
    let code = generate_template_code("const message = '__vize_shared.'", "{{ message }}", false);
    assert_eq!(
        exact_line_count(
            &code,
            "import type * as __vize_shared from 'vize:virtual-ts';"
        ),
        0,
    );
}

#[test]
fn explicit_ref_literal_types_survive_template_unwrap() {
    let script = r#"import { ref } from 'vue'
const direction = ref<'rtl'>('rtl')
"#;
    let template = r#"<Child :direction="direction" />"#;
    let hoisted_code = generate_template_code(script, template, true);
    let embedded_code = generate_template_code(script, template, false);
    let editor_code = generate_template_code_with(script, template, true, true);

    const WIDEN_HELPER: &str = "type $WidenTemplateRef<T> = $IsAny<T> extends true ? T : $IsUnion<T> extends true ? T : T extends string ? string extends T ? string : T : T extends number ? number extends T ? number : T : T extends boolean ? boolean extends T ? boolean : T : T;";
    assert_eq!(
        exact_line_count(SHARED_PREAMBLE_DTS, &format!("export {WIDEN_HELPER}")),
        1,
        "the shared template-ref helper must preserve the exact widening oracle:\n{}",
        SHARED_PREAMBLE_DTS,
    );
    assert_eq!(
        exact_line_count(&embedded_code, &format!("    {WIDEN_HELPER}")),
        1,
        "the embedded template-ref helper must preserve the exact widening oracle:\n{embedded_code}",
    );
    // Hoisted shadows name the shared alias; embedded and editor ones keep the
    // local one, so an editor answer never depends on the shared helpers.
    assert_eq!(
        exact_line_count(
            &editor_code,
            "    type __U<T> = T extends { value: unknown } ? T extends import('vue').Ref ? __vize_shared.$WidenTemplateRef<T['value']> : T : T;",
        ),
        1,
        "editor modules keep the per-file unwrap alias:\n{editor_code}",
    );
    for (code, shadow) in [
        (
            editor_code.clone(),
            "    var direction: __U<__R_direction> = (void 0) as any;",
        ),
        (
            hoisted_code,
            "    var direction: __vize_shared.$TemplateRefUnwrap<__R_direction> = (void 0) as any;",
        ),
        (
            embedded_code,
            "    var direction: __U<__R_direction> = (void 0) as any;",
        ),
    ] {
        assert_eq!(
            exact_line_count(&code, "  type __R_direction = typeof direction;"),
            1,
            "template expressions should capture the exact setup ref type:\n{code}",
        );
        assert_eq!(
            exact_line_count(&code, shadow),
            1,
            "template expressions should emit the exact unwrapped ref shadow:\n{code}",
        );
    }
}

#[test]
fn authored_props_binding_does_not_collide_with_template_props_object() {
    let script = r#"defineProps<{ label?: string }>()
const { props, size } = useField()
"#;
    let code = generate_template_code(
        script,
        r#"<div>{{ props.title }} {{ size }} {{ label }}</div>"#,
        true,
    );

    assert_eq!(
        exact_line_count(&code, "  type __R_props = typeof props;"),
        1,
        "the authored maybe-ref binding must retain its exact template capture:\n{code}",
    );
    assert_eq!(
        exact_line_count(
            &code,
            "    var props: __vize_shared.$TemplateRefUnwrapNarrowed<__R_props> = (void 0) as any;",
        ),
        1,
        "the authored binding must remain the exact template-visible `props`:\n{code}",
    );
    assert_eq!(
        exact_line_count(
            &code,
            "  const __vize_props: __DefineProps<Props> = {} as __DefineProps<Props>;",
        ),
        1,
        "declared props must use the exact collision-free internal object:\n{code}",
    );
    assert_eq!(
        exact_line_count(&code, r#"  const label = __vize_props["label"];"#),
        1,
        "declared prop locals must resolve through the internal object:\n{code}",
    );
    assert_eq!(
        exact_line_count(
            &code,
            "  const props: __DefineProps<Props> = {} as __DefineProps<Props>;",
        ),
        0,
        "the generated object must not redeclare the authored binding:\n{code}",
    );
}

const PROPS_SHADOW_ANCHOR: &str = "  // Anchor before the template scope shadows `props`";

/// #13087: Vue's binding metadata resolves a template `props` to any authored
/// binding of that name (`setup-const`, `setup-let`, `setup-reactive-const`,
/// a prop or rest object), so only the props object itself may share it.
#[test]
fn authored_setup_bindings_named_props_win_over_template_props_object() {
    let generated = "  const props: __DefineProps<Props> = {} as __DefineProps<Props>;";
    let internal = "  const __vize_props: __DefineProps<Props> = {} as __DefineProps<Props>;";
    for (case, script) in [
        (
            "arrow",
            "const { seed } = defineProps<{ seed: number }>()\nconst props = (value: number) => value + seed\n",
        ),
        (
            "object",
            "defineProps<{ seed: number }>()\nconst props = { title: 'Name' }\n",
        ),
        (
            "function",
            "defineProps<{ seed: number }>()\nfunction props(value: number) { return value }\n",
        ),
        (
            "let",
            "defineProps<{ seed: number }>()\nlet props = { title: 'Name' }\n",
        ),
        (
            "reactive",
            "import { reactive } from 'vue'\ndefineProps<{ seed: number }>()\nconst props = reactive({ title: 'Name' })\n",
        ),
        (
            "rest",
            "const { seed, ...props } = defineProps<{ seed: number; title: string }>()\n",
        ),
        (
            "readonly",
            "import { readonly, ref } from 'vue'\ndefineProps<{ seed: number }>()\nconst props = readonly(ref('name'))\n",
        ),
        ("prop", "defineProps<{ props: string; seed: number }>()\n"),
    ] {
        let code = generate_template_code(script, "<p>{{ props }} {{ seed }}</p>", true);
        assert_eq!(exact_line_count(&code, generated), 0, "{case}:\n{code}");
        assert_eq!(exact_line_count(&code, internal), 1, "{case}:\n{code}");
        assert_eq!(
            exact_line_count(&code, PROPS_SHADOW_ANCHOR),
            0,
            "{case}: an unshadowed binding needs no anchor:\n{code}"
        );
    }
    let prop = generate_template_code(
        "defineProps<{ props: string; seed: number }>()\n",
        "<p>{{ props }}</p>",
        true,
    );
    assert_eq!(
        exact_line_count(&prop, r#"  const props = __vize_props["props"];"#),
        1,
        "a prop named `props` resolves to the prop value:\n{prop}"
    );
}

#[test]
fn props_object_binding_keeps_its_template_name() {
    for script in [
        "const props = defineProps<{ seed: number }>()\n",
        "const props = withDefaults(defineProps<{ seed?: number }>(), { seed: 1 })\n",
    ] {
        let code = generate_template_code(script, "<p>{{ props.seed }}</p>", true);
        let declared = |prefix: &str| code.lines().filter(|line| line.starts_with(prefix)).count();
        assert_eq!(declared("  const props: "), 1, "{script}:\n{code}");
        assert_eq!(declared("  const __vize_props: "), 0, "{script}:\n{code}");
        assert_eq!(
            exact_line_count(&code, PROPS_SHADOW_ANCHOR),
            1,
            "{script}:\n{code}"
        );
    }
}

/// #13087: an authored `<script setup>` binding of a template-context name
/// (`$attrs`, `$slots`, `$refs`, `$emit`) is what Vue's compiled template
/// reads (`$setup.$attrs`), so the context does not redeclare it.
#[test]
fn authored_setup_bindings_win_over_template_context_members() {
    let names = ["$attrs", "$slots", "$refs", "$emit"];
    let mut script = vize_carton::String::default();
    for name in names {
        script.push_str(&vize_carton::cstr!("const {name} = {{ title: 1 }}\n"));
    }
    let template =
        "<p>{{ $attrs.title }} {{ $slots.title }} {{ $refs.title }} {{ $emit.title }}</p>";
    let code = generate_template_code(&script, template, true);
    for name in names {
        let declaration = vize_carton::cstr!("    const {name}");
        let redeclared = code
            .lines()
            .filter(|line| {
                line.strip_prefix(declaration.as_str())
                    .is_some_and(|rest| rest.starts_with([' ', ':']))
            })
            .count();
        assert_eq!(redeclared, 0, "{name}:\n{code}");
    }
    let unbound = generate_template_code("const title = 1\n", template, true);
    assert_eq!(
        exact_line_count(
            &unbound,
            "    const $attrs = (void 0) as unknown as $NativeAttrs<import('vue').ComponentPublicInstance['$attrs']>;"
        ),
        1,
        "{unbound}"
    );
}

/// The template-ref registry targets: hoisted modules name the shared SDK
/// declarations, whose bodies are byte-for-byte the per-file ones that the
/// embedded and editor modules keep.
#[test]
fn template_ref_registry_targets_name_the_shared_declarations() {
    let script = r#"import { useTemplateRef } from 'vue'
import Child from './Child.vue'
const box = useTemplateRef('box')
const child = useTemplateRef('child')
const probe = useTemplateRef('probe')
"#;
    let template = r#"<div ref="box" /><Child ref="child" /><Child ref="probe" :label="'x'" />"#;
    let hoisted = generate_template_code(script, template, true);
    let embedded = generate_template_code(script, template, false);
    let editor = generate_template_code_with(script, template, true, true);
    let names = [
        "$DomElement",
        "$TemplateComponentRef",
        "$RefInstanceFactory",
        "$TemplateRefInstance",
    ];
    for name in names {
        let declaration = |code: &str| {
            let prefix = format!("  type {name}<");
            let lines: Vec<_> = code
                .lines()
                .filter(|line| line.starts_with(&prefix))
                .collect();
            assert_eq!(lines.len(), 1, "{name} per-file declaration:\n{code}");
            lines[0].trim_start().to_owned()
        };
        let local = declaration(&embedded);
        assert_eq!(declaration(&editor), local, "editor modules keep {name}");
        assert_eq!(
            exact_line_count(SHARED_PREAMBLE_DTS, &format!("export {local}")),
            1,
            "the shared {name} must be the exact per-file declaration:\n{SHARED_PREAMBLE_DTS}",
        );
        let redeclared = hoisted
            .lines()
            .filter(|line| line.trim_start().starts_with(&format!("type {name}<")))
            .count();
        assert_eq!(
            redeclared, 0,
            "hoisted modules must not redeclare {name}:\n{hoisted}"
        );
    }
    for (code, prefix) in [(&hoisted, "__vize_shared."), (&embedded, "")] {
        assert_eq!(
            exact_line_count(
                code,
                &format!(
                    "  type $TemplateRefs = {{ \"box\": {prefix}$DomElement<\"div\">; \"child\": {prefix}$TemplateComponentRef<typeof Child>; \"probe\": {prefix}$TemplateRefInstance<typeof __vize_template.__vizeRefs, \"38\", typeof Child>; }};"
                ),
            ),
            1,
            "registry targets:\n{code}",
        );
        assert_eq!(
            exact_line_count(
                code,
                &format!(
                    "  var __vize_ref_38 = (undefined as unknown as {prefix}$RefInstanceFactory<typeof Child>)(Child)({{"
                ),
            ),
            1,
            "ref instance probe:\n{code}",
        );
    }
}

#[test]
fn readonly_wrappers_use_type_aware_vue3_template_unwrap() {
    let script = r#"import { readonly, shallowReadonly as freeze, ref } from 'vue';
const wrapped = readonly(ref('value'));
const shallow = freeze(ref('value'));
const plain = readonly({ text: 'value' });"#;
    let template = "<input :value=\"wrapped\" /> {{ shallow }} {{ plain.text }}";
    for (hoist, unwrap, narrowed) in [
        (
            true,
            "__vize_shared.$TemplateRefUnwrap",
            "__vize_shared.$TemplateRefUnwrapNarrowed",
        ),
        (false, "__U", "__UN"),
    ] {
        let code = generate_template_code(script, template, hoist);
        for (name, helper) in [
            ("wrapped", unwrap),
            ("shallow", unwrap),
            ("plain", narrowed),
        ] {
            let capture = format!("  type __R_{name} = typeof {name};");
            let shadow = format!("    var {name}: {helper}<__R_{name}> = (void 0) as any;");
            assert_eq!(exact_line_count(&code, &capture), 1, "{code}");
            assert_eq!(exact_line_count(&code, &shadow), 1, "{code}");
        }
    }
}

#[test]
fn readonly_event_write_maps_only_the_authored_target_and_suffix() {
    use crate::virtual_ts::mapping::ProjectionFeatures;
    let script = "import { readonly, ref } from 'vue'; const ro = readonly(ref(0));";
    let template = r#"<button @click="true &amp;&amp; ro++">+</button>"#;
    let allocator = vize_carton::Allocator::new();
    let (root, errors) = vize_parser::parse(&allocator, template);
    assert!(errors.is_empty());
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();
    let output = generate_virtual_ts_with_offsets_and_checks(
        &summary,
        Some(script),
        Some(&root),
        0,
        0,
        &VirtualTsOptions::default(),
        VirtualTsGenerationOptions::default(),
    );
    let token = output.code.find(".value++;").expect("readonly target") + 1;
    let source = template.find("ro++").unwrap();
    assert_eq!(
        output
            .mapping
            .diagnostic_range_to_authored(token, token + 5),
        Some((source, source + 2))
    );
    assert_eq!(
        output
            .mapping
            .to_authored_for(token, ProjectionFeatures::RENAME),
        None
    );
    let tail = token + "value".len();
    assert_eq!(
        output
            .mapping
            .to_authored_for(tail, ProjectionFeatures::DIAGNOSTICS),
        Some(source + 2)
    );
}

#[test]
fn readonly_event_rewrite_respects_lexical_and_template_shadowing() {
    let script = "import { readonly, ref } from 'vue'; const ro = readonly(ref(0));";
    let template = r#"<button @click="() => { let ro = 0; ro++ }">local</button><button @click="(ro) => ro.preventDefault()">parameter</button><div v-for="({ ro }) in [{ ro: 0 }]"><button @click="ro++">loop</button></div><button @click="() => ro++">readonly</button>"#;
    let code = generate_template_code(script, template, true);
    assert_eq!(code.matches("__R_ro extends Readonly").count(), 1, "{code}");
    assert!(code.contains("let ro = 0; ro++"), "{code}");
    assert!(code.contains("(ro) => ro.preventDefault()"), "{code}");
    assert!(code.contains("ro++;  // handler expression"), "{code}");
}
