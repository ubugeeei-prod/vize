use super::NoArrayIndexKey;
use vize_linter::Linter;
use vize_linter::RuleRegistry;

fn create_linter() -> Linter {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(NoArrayIndexKey));
    Linter::with_registry(registry)
}

#[test]
fn reports_index_used_as_key() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<li v-for="(item, index) in list" :key="index">{{ item }}</li>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 1);
    insta::assert_debug_snapshot!(result.diagnostics);
}

#[test]
fn allows_dynamic_key_argument() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<li v-for="(item, index) in list" :[key]="index">{{ item }}</li>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn reports_object_iteration_index_used_as_key() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<li v-for="(value, key, index) in obj" :key="index">{{ value }}</li>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 1);
}

#[test]
fn reports_index_with_spaces_in_key() {
    let linter = create_linter();
    // `:key=" index "` is still just the index identifier.
    let result = linter.lint_template(
        r#"<li v-for="(item, index) in list" :key=" index ">{{ item }}</li>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 1);
}

#[test]
fn reports_v_bind_key_long_form() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<li v-for="(item, index) in list" v-bind:key="index">{{ item }}</li>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 1);
}

#[test]
fn reports_template_v_for_child_index_key() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<template v-for="(item, index) in list"><li :key="index">{{ item }}</li></template>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 1);
}

#[test]
fn allows_template_v_for_child_stable_key() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<template v-for="(item, index) in list"><li :key="item.id">{{ item }}</li></template>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn allows_stable_id_key() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<li v-for="(item, index) in list" :key="item.id">{{ item }}</li>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn allows_index_composed_into_key() {
    let linter = create_linter();
    // Using the index as part of a larger key string is not a bare index.
    let result = linter.lint_template(
        r#"<li v-for="(item, index) in list" :key="`row-${index}`">{{ item }}</li>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn allows_object_3tuple_key_used_as_key() {
    // For object iteration `(value, key, index)`, the second binding is the
    // stable object key, so `:key="key"` is fine. Only the third binding is the
    // positional counter.
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<li v-for="(value, key, index) in obj" :key="key">{{ value }}</li>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn allows_object_2tuple_property_key() {
    let linter = create_linter();
    for template in [
        r#"<li v-for="(value, key) in object" :key="key">{{ value }}</li>"#,
        r#"<template v-for="(value, key) in object"><li :key="key">{{ value }}</li></template>"#,
        r#"<li v-for="(count, type) in bindingsSummary" :key="type">{{ count }}</li>"#,
        r#"<li v-for="(group, source) in bindingsBySource" :key="source">{{ group }}</li>"#,
        r#"<li v-for="(deps, file) in dependencyGraph" :key="file">{{ deps }}</li>"#,
        r#"<li v-for="(variantResults, variantName) in groupedResults" :key="variantName">{{ variantResults.length }}</li>"#,
    ] {
        let result = linter.lint_template(template, "App.vue");
        assert_eq!(result.error_count, 0, "{template}");
        assert_eq!(result.warning_count, 0, "{template}");
    }
}

#[test]
fn reports_array_index_even_when_named_key() {
    let linter = create_linter();
    for template in [
        r#"<li v-for="(item, key) in [1, 2]" :key="key">{{ item }}</li>"#,
        r#"<li v-for="(item, key) in Array.from(items)" :key="key">{{ item }}</li>"#,
        r#"<li v-for="(item, variantName) in [1, 2]" :key="variantName">{{ item }}</li>"#,
    ] {
        let result = linter.lint_template(template, "App.vue");
        assert_eq!(result.error_count, 0, "{template}");
        assert_eq!(result.warning_count, 1, "{template}");
    }
}

#[test]
fn allows_computed_record_property_name_as_key() {
    let linter = create_linter();
    let result = linter.lint_sfc(
        r#"<script setup lang="ts">
import { computed } from "vue";
const groupedResults = computed(() => {
  const groups: Record<string, string[]> = {};
  groups.variant = ["result"];
  return groups;
});
</script>
<template>
  <div v-for="(variantResults, variantName) in groupedResults" :key="variantName">
    {{ variantResults.length }}
  </div>
</template>"#,
        "VrtPanel.vue",
    );
    assert_eq!(result.error_count, 0);
    assert_eq!(result.warning_count, 0);
}

#[test]
fn reports_short_positional_index_alias() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<span v-for="(token, ti) in line.tokens" :key="ti">{{ token.text }}</span>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 1);
}

#[test]
fn reports_unconventionally_named_array_index() {
    let linter = create_linter();
    for template in [
        r#"<li v-for="(item, row) in list" :key="row">{{ item }}</li>"#,
        r#"<li v-for="(item, itemName) in items" :key="itemName">{{ item }}</li>"#,
    ] {
        let result = linter.lint_template(template, "App.vue");
        assert_eq!(result.warning_count, 1, "{template}");
    }
}

#[test]
fn allows_object_literal_key_even_when_named_index() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<li v-for="(value, index) in { a: 1 }" :key="index">{{ value }}</li>"#,
        "App.vue",
    );
    assert_eq!(result.error_count, 0);
    assert_eq!(result.warning_count, 0);
}

#[test]
fn allows_no_index_alias() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<li v-for="item in list" :key="item.id">{{ item }}</li>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn ignores_index_like_identifier_that_is_not_the_alias() {
    // `idx` is the v-for index; `:key="index"` references some unrelated outer
    // `index`, not the loop index, so it must not be flagged.
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<li v-for="(item, idx) in list" :key="index">{{ item }}</li>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn allows_of_delimiter_with_stable_key() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<li v-for="(item, index) of list" :key="item.id">{{ item }}</li>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn reports_of_delimiter_index_as_key() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<li v-for="(item, index) of list" :key="index">{{ item }}</li>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 1);
}

#[test]
fn ignores_object_destructuring_value_used_as_key() {
    // `{ id }` destructures the value; `id` is not a positional index.
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<li v-for="{ id } in list" :key="id">{{ id }}</li>"#,
        "App.vue",
    );
    assert_eq!(result.warning_count, 0);
}

/// #8974: the second alias of an object declared in the SFC's script is a key.
#[test]
fn allows_second_alias_of_a_script_declared_object() {
    let linter = create_linter();
    for script in [
        "const colors = { Green: '#42b883', Blue: '#3b82f6' }",
        "const colors: Record<string, string> = { Green: '#42b883' }",
        "const colors = reactive({ Green: '#42b883' })",
        "let colors = ref({ Green: '#42b883' })",
    ] {
        let source = format!(
            "<script setup lang=\"ts\">\n{script}\n</script>\n<template>\n  <button v-for=\"(color, label) in colors\" :key=\"label\" type=\"button\">{{{{ label }}}}</button>\n</template>\n"
        );
        let result = linter.lint_sfc(&source, "Colors.vue");
        assert_eq!(
            result.warning_count, 0,
            "{script}: {:?}",
            result.diagnostics
        );
    }
}

#[test]
fn still_reports_second_alias_of_a_script_declared_array_or_other_binding() {
    let linter = create_linter();
    for script in [
        "const colors = ['#42b883', '#3b82f6']",
        "const colors = ref(['#42b883'])",
        "const colorsMap = { Green: '#42b883' }\nconst colors = list()",
    ] {
        let source = format!(
            "<script setup lang=\"ts\">\n{script}\n</script>\n<template>\n  <button v-for=\"(color, label) in colors\" :key=\"label\" type=\"button\">{{{{ label }}}}</button>\n</template>\n"
        );
        let result = linter.lint_sfc(&source, "Colors.vue");
        assert_eq!(
            result.warning_count, 1,
            "{script}: {:?}",
            result.diagnostics
        );
    }
}

#[test]
fn commas_inside_a_destructured_alias_do_not_hide_the_index() {
    let linter = create_linter();
    for (template, expected) in [
        (
            r##"<li v-for="({ id, name, tag }, index) in items" :key="id">{{ name }}{{ tag }}{{ index }}</li>"##,
            0,
        ),
        (
            r##"<li v-for="({ id, name, tag }, index) in items" :key="index">{{ id }}{{ name }}{{ tag }}</li>"##,
            1,
        ),
        (
            r##"<li v-for="([a, b, c], index) in items" :key="index">{{ a }}{{ b }}{{ c }}</li>"##,
            1,
        ),
        (
            r##"<li v-for="({ id, meta: { a, b } }, index) of items" :key="index">{{ id }}{{ a }}{{ b }}</li>"##,
            1,
        ),
        (
            r##"<li v-for="({ id = f(1, 2), name }, index) in items" :key="index">{{ id }}{{ name }}</li>"##,
            1,
        ),
        (
            r##"<li v-for="({ a, b }, key, index) in map" :key="index">{{ a }}{{ b }}{{ key }}</li>"##,
            1,
        ),
        (
            r##"<li v-for="({ id = 'a in b', name }, index) in items" :key="index">{{ id }}{{ name }}</li>"##,
            1,
        ),
        (
            r##"<li v-for="({ label = 'a\'b' }, index) in items" :key="index">{{ label }}</li>"##,
            1,
        ),
        (
            r##"<li v-for="({ label = `${'`'}` }, index) in items" :key="index">{{ label }}</li>"##,
            1,
        ),
        (
            r##"<li v-for="({ label /* ' */ }, index) in items" :key="index">{{ label }}</li>"##,
            1,
        ),
        (
            r##"<li v-for="({}, index) in items" :key="index"></li>"##,
            1,
        ),
        (
            r##"<li v-for="({ a, b }, , index) in { row: { a: 1, b: 2 } }" :key="index">{{ a }}{{ b }}</li>"##,
            1,
        ),
        (
            r##"<li v-for="(value /* a, b */, name) in { a: 1 }" :key="name">{{ value }}</li>"##,
            0,
        ),
        (
            r##"<li v-for="({ a } = { a: 1, b: 2 }, index) in items" :key="index">{{ a }}</li>"##,
            1,
        ),
        (
            r##"<li v-for="(value, label, {}) in records" :key="label">{{ value }}</li>"##,
            0,
        ),
        (
            r##"<li v-for="([], index) in items" :key="index"></li>"##,
            1,
        ),
        (
            r##"<li v-for="({}, key, index) in map" :key="index">{{ key }}</li>"##,
            1,
        ),
        (
            r##"<li v-for="({ pattern = /{/ }, index) in items" :key="index">{{ pattern }}</li>"##,
            1,
        ),
    ] {
        let source = vize_shared_lib::cstr!("<template>{template}</template>");
        let result = linter.lint_sfc(&source, "test.vue");
        assert_eq!(result.warning_count, expected, "{template}");
    }
}
