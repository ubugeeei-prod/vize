//! Computed slot outlet payload mappings and recovery.

use super::generate;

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
