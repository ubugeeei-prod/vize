#![expect(clippy::string_slice, reason = "tests assert by panicking")]
use super::generate_virtual_ts;

fn generate(script: &str, template: &str, script_setup: bool) -> super::super::VirtualTsOutput {
    use vize_semantic::{Analyzer, AnalyzerOptions};

    let allocator = vize_carton::Allocator::new();
    let (root, errors) = vize_parser::parse(&allocator, template);
    assert!(
        errors.is_empty(),
        "template should parse without errors: {errors:?}"
    );

    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    if script_setup {
        analyzer.analyze_script_setup(script);
    } else {
        analyzer.analyze_script_plain(script);
    }
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();

    generate_virtual_ts(&summary, Some(script), Some(&root), 0)
}

#[test]
fn readonly_assignment_keeps_the_write_and_maps_each_read() {
    use crate::virtual_ts::mapping::map_generated_range_to_source;
    let script = "import { readonly } from 'vue'; const plain = readonly({kind:'a', a:1} as {kind:'a'; a:number} | {kind:'b'; b:number});";
    let template = r#"<button @click="plain = { kind: 'b', b: 1 }; plain.b.toFixed()"></button>"#;
    let output = generate(script, template, true);
    for part in ["plain = \n", "{ kind: 'b', b: 1 }", "plain.b.toFixed()"] {
        let pos = output
            .code
            .find(part)
            .unwrap_or_else(|| panic!("{part}: {}", output.code));
        let part = part.strip_suffix('\n').unwrap_or(part);
        let src = template.find(part).unwrap();
        assert_eq!(
            map_generated_range_to_source(output.mapping.spans(), pos, pos + part.len()),
            Some((src, src + part.len())),
            "{part}: {}",
            output.code
        );
    }
    let write = output.code.find("plain = \n").unwrap();
    let shadow = output.code.find("const plain = __vize_assigned").unwrap() + "const ".len();
    assert_eq!(
        output.mapping.semantic_links(),
        &[crate::virtual_ts::VizeSemanticLink {
            source_range: write..write + "plain".len(),
            target_range: shadow..shadow + "plain".len(),
            kind: crate::virtual_ts::VizeSemanticLinkKind::VueSetupTemplateRefUnwrap,
        }]
    );
    let alias = output.code.find("__vize_assigned = ").unwrap();
    let target = template.find("plain").unwrap();
    assert_eq!(
        map_generated_range_to_source(
            output.mapping.spans(),
            alias,
            alias + "__vize_assigned".len()
        ),
        Some((target, target + "plain".len()))
    );
    assert_eq!(
        output.code.matches("__vize_assigned = ").count(),
        1,
        "{}",
        output.code
    );
}

#[test]
fn readonly_assignment_recovery_stays_inside_one_straight_line_handler() {
    let script = "import { readonly, ref } from 'vue'; const plain = readonly({kind:'a', a:1} as {kind:'a'; a:number} | {kind:'b'; b:number}); const ro = readonly(ref({b:1}));";
    for template in [
        r#"<button @click="ro = { b: 1 }; ro.b.toFixed()"></button>"#,
        r#"<button @click="if ($event.shiftKey) return; plain = { kind: 'b', b: 1 }; plain.b.toFixed()"></button>"#,
        r#"<button @click="plain = { kind: 'b', b: 1 }; plain = { kind: 'a', a: 1 }; plain.a.toFixed()"></button>"#,
        r#"<button @click="plain = { kind: 'b', b: 1 }; () => plain.b.toFixed()"></button>"#,
        r#"<button @click="plain = { kind: 'b', b: __vize_assigned }; plain.b.toFixed()"></button>"#,
        r#"<button v-for="plain in list" @click="plain = { kind: 'b', b: 1 }; plain.b.toFixed()"></button>"#,
        r#"<button @click="plain = { kind: &quot;b&quot;, b: 1 }; plain.b.toFixed()"></button>"#,
    ] {
        let output = generate(script, template, true);
        assert_eq!(
            output.code.matches("let __vize_assigned:").count(),
            0,
            "{template}"
        );
    }
}

#[test]
fn inline_event_entities_keep_utf8_identifier_ranges() {
    use crate::virtual_ts::mapping::map_generated_range_to_source;
    let script = "import { readonly, ref } from 'vue'\nconst ro = readonly(ref(0))\nconst é = true";
    for (template, decoded) in [
        (
            r#"<button @click="é &amp;&amp; ro++"></button>"#,
            "é && ro++",
        ),
        (r#"<button @click="é&amp;&amp;ro++"></button>"#, "é&&ro++"),
    ] {
        let output = generate(script, template, true);
        let handler = output.code.find(decoded).unwrap();
        for name in ["é", "ro"] {
            let start = handler + output.code[handler..].find(name).unwrap();
            let source = template.find(name).unwrap();
            assert_eq!(
                map_generated_range_to_source(output.mapping.spans(), start, start + name.len()),
                Some((source, source + name.len())),
                "{name}",
            );
        }
    }
}

#[test]
fn component_template_navigation_mappings() {
    use vize_semantic::{Analyzer, AnalyzerOptions};

    let script = r#"import Child from './Child.vue'
const count = 1
"#;
    let template = r#"<Child label="ready" :count="count" />"#;

    let allocator = vize_carton::Allocator::new();
    let (root, _) = vize_parser::parse(&allocator, template);

    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();

    let output = generate_virtual_ts(&summary, Some(script), Some(&root), 0);

    let tag_start = template.find("Child").unwrap();
    let tag_mapping = output
        .mapping
        .spans()
        .iter()
        .find(|mapping| mapping.src_range == (tag_start..tag_start + "Child".len()))
        .expect("component tag should map to a generated component reference");
    assert_eq!(&output.code[tag_mapping.gen_range.clone()], "Child");

    let static_prop_start = template.find("label").unwrap();
    let static_prop_mapping = output
        .mapping
        .spans()
        .iter()
        .find(|mapping| mapping.src_range == (static_prop_start..static_prop_start + "label".len()))
        .expect("static prop name should map to a generated prop type reference");
    assert_eq!(&output.code[static_prop_mapping.gen_range.clone()], "label");

    let dynamic_prop_start = template.find(":count").unwrap() + 1;
    let dynamic_prop_mapping = output
        .mapping
        .spans()
        .iter()
        .find(|mapping| {
            mapping.src_range == (dynamic_prop_start..dynamic_prop_start + "count".len())
        })
        .expect("dynamic prop name should map to a generated prop type reference");
    assert_eq!(
        &output.code[dynamic_prop_mapping.gen_range.clone()],
        "count"
    );
}

#[test]
fn non_ascii_template_string_literals_are_preserved() {
    let script = r#"import { defineComponent } from '@nuxtjs/composition-api';

const NAVIGATION_ITEMS = [
  { header: 'アカウント' },
  { header: 'コンテンツ管理' },
] as const;

export default defineComponent({
  setup() {
    return { NAVIGATION_ITEMS };
  },
});
"#;
    let template = r#"<template v-for="menu in NAVIGATION_ITEMS">
  <v-list-item :disabled="menu.header === 'アカウント'">
    {{ menu.header }}
  </v-list-item>
</template>"#;

    let output = generate(script, template, false);

    assert!(output.code.contains("menu.header === 'アカウント'"));
    assert!(output.code.contains("header: 'コンテンツ管理'"));
    assert!(
        !output.code.contains("ã"),
        "virtual TS must not contain mojibake:\n{}",
        output.code
    );
}

#[test]
fn non_ascii_template_string_literals_survive_comment_stripping() {
    let script = r#"const menu = { header: 'アカウント' }"#;
    let template =
        r#"<div :title="/* leading */ menu.header === 'アカウント' ? '選択中' : '通常'"></div>"#;

    let output = generate(script, template, true);

    assert!(output.code.contains("menu.header === 'アカウント'"));
    assert!(output.code.contains("'選択中'"));
    assert!(output.code.contains("'通常'"));
    assert!(
        !output.code.contains("ã"),
        "comment stripping must keep UTF-8 literals intact:\n{}",
        output.code
    );
}

#[test]
fn commented_prop_checks_map_members_to_their_authored_bytes() {
    use crate::virtual_ts::mapping::map_generated_range_to_source;
    let script = "import Child from './Child.vue'\nconst state = { height: 100 }";
    for value in [
        "state.height - 30 /* padding-top */ -\n  state.missing /* padding-bottom 雪 */",
        "/* 🧭 */ state.height - 30 /* padding-top */ -\r\n  state.missing",
        "state.height - 30 // padding-top\n  - state.missing",
        "state.height - 30 - // padding-top\nstate.missing",
        "state.height - 30 - /*雪*/state.missing",
        "state./*雪*/missing",
        "state.// note\nmissing",
        "state.height - 30 - state.missing",
        "state.height + Number('/* literal */') - state.missing",
    ] {
        let template = vize_carton::cstr!("<Child :min-height=\"{value}\" />");
        let output = generate(script, &template, true);
        let member = "missing";
        let authored_start = template.find(member).unwrap();
        let expected = (authored_start, authored_start + member.len());
        // Cover both the per-prop initializer and the checked props literal.
        // The string literal and unstripped cases keep their old identity map.
        for check in ["const __vize_prop_check_", "\"minHeight\":"] {
            let start = output.code.find(check).unwrap();
            let generated_start = start + output.code.get(start..).unwrap().find(member).unwrap();
            let mapping = output.mapping.spans().iter().find(|mapping| {
                mapping.gen_range.start <= start
                    && generated_start + member.len() <= mapping.gen_range.end
                    && mapping.src_range.start <= authored_start
                    && authored_start + member.len() <= mapping.src_range.end
            });
            assert!(
                mapping.is_some(),
                "{value:?} {check} must own its generated copy"
            );
            let actual = map_generated_range_to_source(
                output.mapping.spans(),
                generated_start,
                generated_start + member.len(),
            );
            assert_eq!(actual, Some(expected), "{value:?} {check}: {}", output.code);
        }
    }
}

#[test]
fn merged_class_style_checks_keep_authored_comment_fragments() {
    use crate::virtual_ts::mapping::map_generated_range_to_source;

    let script = "import Child from './Child.vue'\nconst state = { label: 'ok' }";
    for (name, first, value) in [
        ("class", ":class=\"state.label\"", "/* 雪 */ state.missing"),
        ("style", "style=\"color:red\"", "/* 🧭 */ state.missing"),
        ("style", ":style=\"state.label\"", "state./*雪*/missing"),
        (
            "class",
            ":class=\"state.label\"",
            "(/* left */ state.label, // note\r\nstate.missing)",
        ),
        ("style", ":style=\"state.label\"", "state.missing"),
    ] {
        let template = vize_carton::cstr!("<Child {first} :{name}=\"{value}\" />");
        let output = generate(script, &template, true);
        let member = "missing";
        let authored_start = template.find(member).unwrap();
        let expected = (authored_start, authored_start + member.len());
        // The merged literal is a second copy of the bound value. Both
        // copies must map to the same original name without hiding errors.
        let key = vize_carton::cstr!("\"{name}\": [");
        let start = output.code.find(key.as_str()).unwrap();
        let generated_start = start + output.code.get(start..).unwrap().find(member).unwrap();
        let value_start = template.find(value).unwrap();
        let value_range = value_start..value_start + value.len();
        let row = output
            .mapping
            .spans()
            .iter()
            .find(|mapping| {
                mapping.gen_range.start <= start
                    && generated_start + member.len() <= mapping.gen_range.end
                    && mapping.src_range.start <= authored_start
                    && authored_start + member.len() <= mapping.src_range.end
            })
            .unwrap();
        assert_eq!(
            row.sub_spans
                .iter()
                .filter(|span| span.src_range == value_range)
                .count(),
            1,
            "{template}: the complete binding is retained for lint"
        );
        assert_eq!(
            map_generated_range_to_source(
                output.mapping.spans(),
                generated_start,
                generated_start + member.len(),
            ),
            Some(expected),
            "{template}: {}",
            output.code
        );
    }
}

#[test]
fn dynamic_prop_name_and_trimmed_value_keep_exact_authored_ranges() {
    use crate::virtual_ts::mapping::map_generated_range_to_source;
    let script = "import Child from './Child.vue'\nconst names = { key: 'value' }\nconst state = { label: 'ready' }";
    for value in [
        "state.missing",
        "  state.missing  ",
        "\n\tstate.missing\r\n",
        "　state.missing",
        " /* 雪 */ state.missing ",
        " state.missing + state.label ",
        "state.missing /* &quot;q&quot; */",
        "  /* &quot;雪&quot; */ state.missing",
        "/* &quot;a&quot; */ state.missing /* &quot;b&quot; */",
        "state&#46;missing",
        "state&#x2e;missing",
        "state&#46;missing /* &quot;雪&quot; */",
    ] {
        let template = vize_carton::cstr!("<Child :[names.key]=\"{value}\" />");
        let output = generate(script, &template, true);
        let check = ")(names.key)]: ";
        let start = output.code.find(check).expect("dynamic props literal");
        let name_start = start + 2;
        let value_start = start + check.len();
        let generated_member = value_start
            + output
                .code
                .get(value_start..)
                .unwrap()
                .find("missing")
                .unwrap();
        for (generated, authored) in [
            (name_start..name_start + "names.key".len(), "names.key"),
            (
                generated_member..generated_member + "missing".len(),
                "missing",
            ),
        ] {
            let authored_start = template.find(authored).unwrap();
            assert_eq!(
                map_generated_range_to_source(
                    output.mapping.spans(),
                    generated.start,
                    generated.end
                ),
                Some((authored_start, authored_start + authored.len())),
                "{value:?} {authored}: {}",
                output.code,
            );
        }
    }
}

#[test]
fn dynamic_prop_entity_value_does_not_reuse_identical_key_bytes() {
    use crate::virtual_ts::mapping::map_generated_range_to_source;
    let script = "import Child from './Child.vue'\nconst holder = { label:'value' }";
    for template in [
        "<Child :[holder.missing]=\"holder.miss&#105;ng\" />",
        "<Child v-bind:[holder.missing]='holder.miss&#105;ng' />",
        "<Child :[holder.missing]=\"holder.missin&#103;\" />",
        "<Child v-bind:[holder.missing]='holder.missin&#103;' />",
    ] {
        let output = generate(script, template, true);
        let check = ")(holder.missing)]: ";
        let start = output.code.find(check).unwrap();
        let key = start + 2;
        let value = start + check.len();
        let key_src = template.find("holder.missing").unwrap();
        let value_src = template.rfind("holder.").unwrap();
        assert_eq!(
            map_generated_range_to_source(
                output.mapping.spans(),
                key,
                key + "holder.missing".len()
            ),
            Some((key_src, key_src + "holder.missing".len()))
        );
        assert_eq!(
            map_generated_range_to_source(
                output.mapping.spans(),
                value,
                value + "holder.missing".len()
            ),
            Some((value_src, template.len() - "\" />".len()))
        );
    }
}

#[test]
fn computed_slot_value_mapping_owns_the_authored_value_not_the_key() {
    use crate::virtual_ts::mapping::map_generated_range_to_source;
    let script = "const state = { label: 'ok' }";
    for template in [
        "<slot :[state.missing]=\"state.missin&#103;\" />",
        "<slot v-bind:[state.missing]='state.missin&#103;' />",
    ] {
        let output = generate(script, template, true);
        let marker = "[state.missing]: state.missing";
        let start = output.code.find(marker).expect("computed slot payload");
        for (generated, authored) in [
            (start + 1, template.find("state.missing").unwrap()),
            (
                start + "[state.missing]: ".len(),
                template.find("state.missin&#103;").unwrap(),
            ),
        ] {
            assert_eq!(
                map_generated_range_to_source(
                    output.mapping.spans(),
                    generated + 1,
                    generated + "state".len()
                ),
                Some((authored + 1, authored + "state".len())),
                "{template}",
            );
        }
        assert_eq!(output.code.matches(marker).count(), 1);
    }
}

#[test]
fn computed_slot_incomplete_value_keeps_standalone_recovery() {
    let script = "const key = 'label' as const; const state = { label: 'ok' }; defineSlots<{default(props:{label:()=>void}):unknown}>()";
    let template = "<slot :[key]=\"() => {\" /><slot :[key]=\"state.missing\" />";
    let output = generate(script, template, true);
    assert_eq!(
        output
            .code
            .lines()
            .map(str::trim)
            .filter(|line| line.split_once(": ").map(|(key, _)| key) == Some("[key]"))
            .collect::<Vec<_>>(),
        ["[key]: undefined as any,", "[key]: state.missing,"],
    );
    let allocator = oxc_allocator::Allocator::default();
    let parsed =
        oxc_parser::Parser::new(&allocator, &output.code, oxc_span::SourceType::ts()).parse();
    assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
}

#[test]
fn computed_keyword_payloads_keep_existing_reserved_binding_normalization() {
    let script = "defineProps<{class:\"label\",new:string,true:number,null:number,from:string}>(); const key = 'label' as const; const holder={class:'ok'}";
    let template = r#"<slot :[key]="class" />
<slot :[key]="class + true" />
<slot :[key]="(class)" />
<slot :[key]="true ? class : new" />
<slot :[key]="true + class" />
<slot :[key]="(class + true + null)" />
<slot :[key]="true" />
<slot :[class]="new" />
<slot :[key]="new" />
<slot :[key]="class.missing" />
<slot :[key]="class // note" />
<slot :[key]="class { value = 1 }" />
<slot :[key]="holder.class" />
<slot :[key]="/class|new/.source" />
<slot :[key]="((from: number) => from)(1)" />
<slot v-for="from in [1]" :[key]="from" />"#;
    let output = generate(script, template, true);
    let entries: Vec<_> = output
        .code
        .lines()
        .map(str::trim)
        .filter(|line| line.split_once(": ").map(|(key, _)| key) == Some("[key]"))
        .collect();
    assert_eq!(
        entries,
        [
            "[key]: props[\"class\"],",
            "[key]: props[\"class\"] + true,",
            "[key]: (props[\"class\"]),",
            "[key]: true ? props[\"class\"] : props[\"new\"],",
            "[key]: true + props[\"class\"],",
            "[key]: (props[\"class\"] + true + null),",
            "[key]: true,",
            "[key]: props[\"new\"],",
            "[key]: props[\"class\"].missing,",
            "[key]: props[\"class\"] // note",
            "[key]: class { value = 1 },",
            "[key]: holder.class,",
            "[key]: /class|new/.source,",
            "[key]: ((from: number) => from)(1),",
            "[key]: from,",
        ]
    );
    let hard_key = "[props[\"class\"]]: props[\"new\"],";
    assert_eq!(output.code.matches(hard_key).count(), 1);
    let allocator = oxc_allocator::Allocator::default();
    let parsed =
        oxc_parser::Parser::new(&allocator, &output.code, oxc_span::SourceType::ts()).parse();
    assert_eq!(parsed.diagnostics.len(), 0);
}

#[test]
fn dynamic_prop_single_entity_owns_the_complete_authored_value() {
    use crate::virtual_ts::mapping::map_generated_range_to_source;
    let script = "import Child from './Child.vue'\nconst key = 'value' as const";
    for (template, entity, decoded) in [
        (r#"<Child :[key]="&#109;" />"#, "&#109;", "m"),
        (r#"<Child v-bind:[key]='&#120;' />"#, "&#120;", "x"),
        (r#"<Child :[key]="  &#x96ea;  " />"#, "&#x96ea;", "雪"),
    ] {
        let output = generate(script, template, true);
        let marker = ")(key)]: ";
        let start = output.code.find(marker).unwrap() + marker.len();
        let end = start + decoded.len();
        assert_eq!(&output.code[start..end], decoded);
        let source = template.find(entity).unwrap();
        assert_eq!(
            map_generated_range_to_source(output.mapping.spans(), start, end),
            Some((source, source + entity.len())),
            "{template}",
        );
    }
}

#[test]
fn dynamic_prop_terminal_comments_keep_exact_ranges_and_delimiters() {
    use crate::virtual_ts::mapping::map_generated_range_to_source;
    let script = "import Child from './Child.vue'\nconst names = { key: 'value' }\nconst state = { label: 'ready' }";
    for (value, suffix) in [
        ("state.missing // comment", "\n },"),
        ("{ value: state.missing }.value // 雪", "\n },"),
        ("state.missing // crlf\r\n  ", "\n },"),
        ("state.label, state.missing // sequence", "\n)\n },"),
        ("state.missing + 'https://example.com'", " },"),
    ] {
        let template = vize_carton::cstr!("<Child :[names.key]=\"{value}\" />");
        let output = generate(script, &template, true);
        let check = ")(names.key)]: ";
        let value_start = output.code.find(check).expect("computed prop literal") + check.len();
        let value_at = value_start + usize::from(value.contains(", state.missing"));
        let value = value.trim();
        let value_end = value_at + value.len();
        assert_eq!(&output.code[value_at..value_end], value);
        assert_eq!(
            &output.code[value_end..value_end + suffix.len()],
            suffix,
            "{value:?}: {}",
            output.code
        );
        let authored = template.find("missing").unwrap();
        let generated = value_at + value.find("missing").unwrap();
        assert_eq!(
            map_generated_range_to_source(
                output.mapping.spans(),
                generated,
                generated + "missing".len()
            ),
            Some((authored, authored + "missing".len())),
        );
        let value_source = template.find(value).unwrap();
        assert!(
            output
                .mapping
                .spans()
                .iter()
                .flat_map(|map| &map.sub_spans)
                .any(
                    |span| span.src_range == (value_source..value_source + value.len())
                        && span.gen_range == (value_at..value_end)
                )
        );
    }
}
