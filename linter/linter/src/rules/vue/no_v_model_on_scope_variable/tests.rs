use super::NoVModelOnScopeVariable;
use crate::linter::Linter;
use crate::rule::RuleRegistry;

/// `(assigned text, label text, label offset, message)` of every finding.
fn lint(source: &str) -> Vec<(String, String, usize, String)> {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(NoVModelOnScopeVariable));
    let text = |start: u32, end: u32| source.get(start as usize..end as usize).unwrap().to_owned();
    Linter::with_registry(registry)
        .lint_template(source, "test.vue")
        .diagnostics
        .iter()
        .map(|diagnostic| {
            let label = &diagnostic.labels[0];
            assert!(diagnostic.fix.is_none());
            (
                text(diagnostic.start, diagnostic.end),
                text(label.start, label.end),
                label.start as usize,
                diagnostic.message.to_string(),
            )
        })
        .collect()
}

/// Assert one finding on `name`, declared at `declared` by `kind`.
fn assert_reports(source: &str, name: &str, declared: &str, kind: &str) {
    let offset = source.find(declared).unwrap() + declared.find(name).unwrap();
    assert_eq!(
        lint(source),
        vec![(
            name.to_owned(),
            name.to_owned(),
            offset,
            format!("`{name}` is a read-only `{kind}` binding, so `v-model` cannot assign it"),
        )],
        "{source}"
    );
}

#[test]
fn reports_v_for_aliases() {
    assert_reports(
        r#"<input v-for="item in items" v-model="item">"#,
        "item",
        "item in",
        "v-for",
    );
    assert_reports(
        r#"<input v-for="(item, index) in items" v-model="index">"#,
        "index",
        "index)",
        "v-for",
    );
    assert_reports(
        r#"<li v-for="{ id: key, name } in items"><input v-model="name"></li>"#,
        "name",
        "name }",
        "v-for",
    );
    assert_reports(
        r#"<li v-for="{ name: title } in items"><Field v-model:value="title" /></li>"#,
        "title",
        "title }",
        "v-for",
    );
}

#[test]
fn reports_slot_props() {
    assert_reports(
        r#"<Field v-slot="{ value }"><input v-model="value"></Field>"#,
        "value",
        "value }",
        "v-slot",
    );
    assert_reports(
        r#"<Field><template #default="slotProps"><input v-model="slotProps"></template></Field>"#,
        "slotProps",
        "slotProps",
        "v-slot",
    );
}

#[test]
fn labels_the_binding_rather_than_the_same_word_elsewhere() {
    for (source, name, declared, kind) in [
        (
            r#"<Field v-slot="{ label = 'value', value }"><input v-model="value"></Field>"#,
            "value",
            "value }",
            "v-slot",
        ),
        (
            r#"<Field v-slot="{ other = props.value, value }"><input v-model="value"></Field>"#,
            "value",
            "value }",
            "v-slot",
        ),
        (
            r#"<Field v-slot="{ id, ...rest }"><input v-model="rest"></Field>"#,
            "rest",
            "rest }",
            "v-slot",
        ),
        (
            r#"<li v-for="({ label = 'name', name }, index) in items"><input v-model="name"></li>"#,
            "name",
            "name }",
            "v-for",
        ),
    ] {
        assert_reports(source, name, declared, kind);
    }
}

#[test]
fn sees_through_parentheses_and_type_assertions() {
    assert_reports(
        r#"<input v-for="item in items" v-model="(item as string)">"#,
        "item",
        "item in",
        "v-for",
    );
    assert_reports(
        r#"<input v-for="item in items" v-model="item!">"#,
        "item",
        "item in",
        "v-for",
    );
}

#[test]
fn the_innermost_declaration_owns_a_shadowed_name() {
    assert_reports(
        r#"<ul v-for="item in lists"><li v-for="(item, i) in item"><input v-model="item"></li></ul>"#,
        "item",
        "item, i",
        "v-for",
    );
    // The slot of an element is inside that element's loop.
    assert_reports(
        r#"<Field v-for="row in rows" v-slot="{ row }"><input v-model="row"></Field>"#,
        "row",
        "row }",
        "v-slot",
    );
}

#[test]
fn allows_writable_targets() {
    for source in [
        r#"<input v-for="item in items" v-model="item.name">"#,
        r#"<input v-for="(item, index) in items" v-model="items[index]">"#,
        r#"<input v-for="item in items" v-model="itemName">"#,
        r#"<input v-for="{ item: entry } in items" v-model="item">"#,
        r#"<Field v-slot="{ field }"><input v-model="field.value"></Field>"#,
        r#"<li v-for="item in items">{{ item }}</li><input v-model="item">"#,
        r#"<input v-for="item in items" :value="item">"#,
        r#"<input v-model="item">"#,
    ] {
        assert!(lint(source).is_empty(), "{source}: {:?}", lint(source));
    }
}

#[test]
fn a_component_does_not_see_its_own_slot_props() {
    assert!(lint(r#"<Field v-slot="{ value }" v-model="value">{{ value }}</Field>"#).is_empty());
}

#[test]
fn renders_the_complete_diagnostic() {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(NoVModelOnScopeVariable));
    let result = Linter::with_registry(registry).lint_template(
        r#"<input v-for="(item, index) in items" v-model="item">"#,
        "test.vue",
    );
    insta::with_settings!({ snapshot_path => "../snapshots" }, {
        insta::assert_debug_snapshot!(result.diagnostics);
    });
}

#[test]
fn labels_the_whole_value_when_it_is_written_with_character_references() {
    let source = include_str!(
        "../../../../../../tests/_fixtures/differential/linter/no-v-model-on-scope-variable-character-references-15103/template.html.txt"
    );
    let declared = "{ kind = &quot;a&quot;, value }";
    let findings = lint(source);
    assert_eq!(findings.len(), 1, "{source}");
    assert_eq!(findings[0].0, "value");
    assert_eq!(findings[0].1, declared);
    assert_eq!(findings[0].2, source.find(declared).unwrap());
}
