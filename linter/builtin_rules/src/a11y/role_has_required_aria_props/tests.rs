use super::RoleHasRequiredAriaProps;
use vize_linter::Linter;
use vize_linter::RuleRegistry;

fn create_linter() -> Linter {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(RoleHasRequiredAriaProps));
    Linter::with_registry(registry)
}

#[test]
fn test_valid_checkbox_with_checked() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<div role="checkbox" aria-checked="false">Check</div>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_valid_checkbox_with_dynamic_checked() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<div role="checkbox" :aria-checked="checked">Check</div>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn object_binding_does_not_hide_a_missing_required_property() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<input role="combobox" aria-expanded="false" v-bind="fieldProps" />"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 1);
}

#[test]
fn native_checked_inputs_do_not_require_aria_checked() {
    let linter = create_linter();
    for source in [
        r#"<input type="checkbox" role="switch" />"#,
        r#"<input type="checkbox" role="menuitemcheckbox" />"#,
        r#"<input :type="'checkbox'" role="switch" />"#,
        r#"<input type="radio" role="menuitemradio" />"#,
    ] {
        let result = linter.lint_template(source, "test.vue");
        assert_eq!(result.warning_count, 0, "{source}");
    }
}

#[test]
fn non_native_or_dynamic_input_types_still_require_aria_checked() {
    let linter = create_linter();
    for source in [
        r#"<div role="switch"></div>"#,
        r#"<input type="text" role="switch" />"#,
        r#"<input :type="kind" role="switch" />"#,
    ] {
        let result = linter.lint_template(source, "test.vue");
        assert_eq!(result.warning_count, 1, "{source}");
    }
}

#[test]
fn wai_aria_12_role_requirements_are_complete() {
    let linter = create_linter();
    for source in [
        r#"<input role="combobox" aria-expanded="false" />"#,
        r#"<div role="menuitemcheckbox" tabindex="-1">Bold</div>"#,
        r#"<div role="menuitemradio" tabindex="-1">Left</div>"#,
        r#"<li role="treeitem">Node</li>"#,
    ] {
        let result = linter.lint_template(source, "test.vue");
        assert_eq!(result.warning_count, 1, "{source}");
    }
}

#[test]
fn test_invalid_checkbox_missing_checked() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<div role="checkbox">Check</div>"#, "test.vue");
    assert_eq!(result.warning_count, 1);
}

#[test]
fn test_invalid_bound_literal_checkbox_missing_checked() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<div :role="'checkbox'">Check</div>"#, "test.vue");
    assert_eq!(result.warning_count, 1);
}

#[test]
fn test_invalid_slider_missing_valuenow() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<div role="slider">Slider</div>"#, "test.vue");
    // slider requires aria-valuenow
    assert!(result.warning_count >= 1);
}

#[test]
fn test_valid_no_required_props() {
    let linter = create_linter();
    // "button" role has no required ARIA props
    let result = linter.lint_template(r#"<div role="button">Button</div>"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_valid_no_role() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<div>Content</div>"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_valid_component_skipped() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<MyCheckbox role="checkbox">Check</MyCheckbox>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn static_separators_do_not_require_a_value() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<hr role="separator" /><div role="separator"></div>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn a_slot_outlet_is_not_an_element_with_a_role() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<slot role="checkbox" /><slot :role="'checkbox'" /><slot name="item" role="switch" /><div role="checkbox">fallback</div>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 1);
}

#[test]
fn role_tokens_are_split_trimmed_and_lowercased() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<div role="switch checkbox">a</div><div role="SLIDER">b</div><div role=" checkbox ">c</div>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 4);
    assert_eq!(
        result
            .diagnostics
            .iter()
            .map(|diagnostic| diagnostic.message.as_str())
            .collect::<Vec<_>>(),
        [
            "Elements with role=\"switch\" must have the 'aria-checked' attribute",
            "Elements with role=\"checkbox\" must have the 'aria-checked' attribute",
            "Elements with role=\"slider\" must have the 'aria-valuenow' attribute",
            "Elements with role=\"checkbox\" must have the 'aria-checked' attribute",
        ]
    );
}

#[test]
fn an_object_bind_does_not_supply_a_missing_aria_property() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<div role="checkbox" v-bind="attrs"></div><div role="slider" v-bind="$attrs"></div><div role="option" v-bind="{ id: 'x' }"></div>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 3);
}

#[test]
fn an_uppercase_aria_attribute_satisfies_the_role() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<div ROLE="checkbox" ARIA-CHECKED="false">a</div>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn vue_is_substitution_is_not_a_native_role_host() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<div is="vue:my-item" role="checkbox">b</div><template v-if="ok" role="checkbox">x</template>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn focusable_separators_require_a_value() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<div role="separator" tabindex="0"></div><div role="separator" :tabindex="index"></div>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 2);
}

#[test]
fn native_elements_supply_the_state_of_their_own_role() {
    let linter = create_linter();
    for (source, expected) in [
        (r#"<h2 role="heading">a</h2>"#, 0),
        (r#"<input type="range" role="slider" />"#, 0),
        (r#"<input :type="'range'" role="slider" />"#, 0),
        (r#"<input type="CHECKBOX" role="switch" />"#, 0),
        (r#"<meter role="meter" value="1"></meter>"#, 0),
        (r#"<select role="combobox"></select>"#, 0),
        (r#"<select size="1" role="combobox"></select>"#, 0),
        (r#"<select><option role="option">a</option></select>"#, 0),
        // With several rows, a select is a listbox. It lacks both properties.
        (r#"<select multiple role="combobox"></select>"#, 2),
        (r#"<select :multiple="many" role="combobox"></select>"#, 2),
        (r#"<select size="4" role="combobox"></select>"#, 2),
        // Another element, type or role still has to set the property.
        (r#"<div role="heading">a</div>"#, 1),
        (r#"<h2 role="slider">a</h2>"#, 1),
        (r#"<input type="text" role="slider" />"#, 1),
        (r#"<input :type="kind" role="slider" />"#, 1),
        (r#"<input type="range" role="switch" />"#, 1),
        (r#"<li role="option">a</li>"#, 1),
    ] {
        let sfc = vize_shared_lib::cstr!("<template>{source}</template>");
        let result = linter.lint_sfc(&sfc, "test.vue");
        assert_eq!(result.warning_count, expected, "{source}");
    }
}
