//! vue/no-duplicate-attributes
//!
//! Disallow duplicate attributes on the same element.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <div id="foo" id="bar"></div>
//! <div :class="foo" class="bar"></div>
//! ```
//!
//! ### Valid
//! ```vue
//! <div id="foo"></div>
//! <div :class="foo"></div>
//! ```

mod directive_identity;

use vize_ast::{ElementNode, PropNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_shared_lib::SmallVec;
use vize_shared_lib::String;
use vize_shared_lib::ToCompactString;
use vize_shared_lib::cstr;
use vize_shared_lib::is_builtin_directive;

static META: RuleMeta = RuleMeta {
    name: "vue/no-duplicate-attributes",
    description: "Disallow duplicate attributes on the same element",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Error,
};

/// Disallow duplicate attributes
pub struct NoDuplicateAttributes {
    /// Allow :class and class to coexist
    pub allow_coexist_class: bool,
    /// Allow :style and style to coexist
    pub allow_coexist_style: bool,
}

impl Default for NoDuplicateAttributes {
    fn default() -> Self {
        Self {
            allow_coexist_class: true,
            allow_coexist_style: true,
        }
    }
}

impl Rule for NoDuplicateAttributes {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::ELEMENT
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        let mut seen_attrs = Seen::default();
        let mut seen_directives = Seen::default();
        let mut seen_custom_directives = Seen::default();

        for prop in element.props.iter() {
            match prop {
                PropNode::Attribute(attr) => {
                    let name = lowercase(attr.name);

                    // Check for duplicate static attributes
                    if seen_attrs.contains(name.as_str()) {
                        ctx.error_with_help(
                            ctx.t_fmt(
                                "vue/no-duplicate-attributes.message",
                                &[("attr", name.as_str())],
                            ),
                            &attr.loc,
                            ctx.t("vue/no-duplicate-attributes.help"),
                        );
                    } else {
                        seen_attrs.insert(name.clone());
                    }

                    if seen_directives.contains(name.as_str())
                        && !self.can_coexist_with_bound_attribute(name.as_str())
                    {
                        ctx.error_with_help(
                            ctx.t_fmt(
                                "vue/no-duplicate-attributes.message",
                                &[("attr", name.as_str())],
                            ),
                            &attr.loc,
                            ctx.t("vue/no-duplicate-attributes.help"),
                        );
                    }
                }
                PropNode::Directive(dir) => {
                    // Handle v-bind directives
                    if dir.name == "bind" {
                        if let Some(ref arg) = dir.arg {
                            let Some(arg_name) = get_static_expression_content(arg) else {
                                continue;
                            };
                            let arg_name = lowercase(&arg_name);
                            let arg_name_str = arg_name.as_str();

                            // Check for duplicate directives
                            if seen_directives.contains(arg_name_str) {
                                ctx.error_with_help(
                                    ctx.t_fmt(
                                        "vue/no-duplicate-attributes.message",
                                        &[("attr", &cstr!("v-bind:{}", arg_name))],
                                    ),
                                    &dir.loc,
                                    ctx.t("vue/no-duplicate-attributes.help"),
                                );
                            } else {
                                seen_directives.insert(arg_name.clone());
                            }

                            if seen_attrs.contains(arg_name_str)
                                && !self.can_coexist_with_bound_attribute(arg_name_str)
                            {
                                ctx.error_with_help(
                                    ctx.t_fmt(
                                        "vue/no-duplicate-attributes.message",
                                        &[("attr", &cstr!("v-bind:{}", arg_name))],
                                    ),
                                    &dir.loc,
                                    ctx.t("vue/no-duplicate-attributes.help"),
                                );
                            }
                        }
                    }
                    // Handle v-on directives
                    else if dir.name == "on" {
                        if let Some(ref arg) = dir.arg {
                            let Some(event_name) = get_static_expression_content(arg) else {
                                continue;
                            };
                            // Include modifiers in the key to allow @keydown.left and @keydown.right
                            let modifiers: SmallVec<[&str; 4]> =
                                dir.modifiers.iter().map(|m| m.content).collect();
                            let event_key = if modifiers.is_empty() {
                                cstr!("on:{}", event_name)
                            } else {
                                cstr!("on:{}.{}", event_name, modifiers.join("."))
                            };
                            if seen_directives.contains(event_key.as_str()) {
                                let display_name = if modifiers.is_empty() {
                                    cstr!("v-on:{}", event_name)
                                } else {
                                    cstr!("v-on:{}.{}", event_name, modifiers.join("."))
                                };
                                ctx.error_with_help(
                                    ctx.t_fmt(
                                        "vue/no-duplicate-attributes.message",
                                        &[("attr", &display_name)],
                                    ),
                                    &dir.loc,
                                    ctx.t("vue/no-duplicate-attributes.help"),
                                );
                            } else {
                                seen_directives.insert(event_key);
                            }
                        }
                    }
                    // Handle v-model
                    else if dir.name == "model" {
                        let model_key = if let Some(ref arg) = dir.arg {
                            let Some(arg_name) = get_static_expression_content(arg) else {
                                continue;
                            };
                            cstr!("model:{arg_name}")
                        } else {
                            "model:modelValue".into()
                        };
                        if seen_directives.contains(model_key.as_str()) {
                            ctx.error_with_help(
                                ctx.t_fmt(
                                    "vue/no-duplicate-attributes.message",
                                    &[("attr", "v-model")],
                                ),
                                &dir.loc,
                                ctx.t("vue/no-duplicate-attributes.help"),
                            );
                        } else {
                            seen_directives.insert(model_key);
                        }
                    } else {
                        let name = dir.raw_name.unwrap_or(dir.name);
                        let Some(key) = directive_identity::key(dir) else {
                            continue;
                        };
                        let seen = if is_builtin_directive(dir.name) {
                            &mut seen_directives
                        } else {
                            &mut seen_custom_directives
                        };
                        if !seen.insert(key) {
                            ctx.error_with_help(
                                ctx.t_fmt("vue/no-duplicate-attributes.message", &[("attr", name)]),
                                &dir.loc,
                                ctx.t("vue/no-duplicate-attributes.help"),
                            );
                        }
                    }
                }
            }
        }
    }
}

/// The names one element has spelled so far. An element carries a handful of
/// attributes, so a scan of an inline list replaces a hash set per element.
#[derive(Default)]
struct Seen(SmallVec<[String; 8]>);

impl Seen {
    fn contains(&self, name: &str) -> bool {
        self.0.iter().any(|seen| seen.as_str() == name)
    }

    /// Record `name`; `false` when it was already seen.
    fn insert(&mut self, name: String) -> bool {
        if self.contains(name.as_str()) {
            return false;
        }
        self.0.push(name);
        true
    }
}

/// `str::to_lowercase` into the inline string type, without a heap string for
/// the ASCII names attributes almost always are.
fn lowercase(name: &str) -> String {
    if name.is_ascii() {
        let mut lower = String::from(name);
        lower.make_ascii_lowercase();
        lower
    } else {
        String::from(name.to_lowercase())
    }
}

impl NoDuplicateAttributes {
    fn can_coexist_with_bound_attribute(&self, name: &str) -> bool {
        (name == "class" && self.allow_coexist_class)
            || (name == "style" && self.allow_coexist_style)
    }
}

/// Get content from a static directive argument.
fn get_static_expression_content(expr: &vize_ast::ExpressionNode) -> Option<String> {
    match expr {
        vize_ast::ExpressionNode::Simple(s) if s.is_static => Some(s.content.to_compact_string()),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::NoDuplicateAttributes;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoDuplicateAttributes::default()));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_valid_unique_attributes() {
        let linter = create_linter();
        let result =
            linter.lint_template_rules_only(r#"<div id="foo" class="bar"></div>"#, "test.vue");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_invalid_duplicate_id() {
        let linter = create_linter();
        let result =
            linter.lint_template_rules_only(r#"<div id="foo" id="bar"></div>"#, "test.vue");
        assert_eq!(result.error_count, 1);
        insta::assert_debug_snapshot!(result.diagnostics);
    }

    #[test]
    fn test_valid_class_coexist() {
        let linter = create_linter();
        let result =
            linter.lint_template_rules_only(r#"<div :class="foo" class="bar"></div>"#, "test.vue");
        // Default allows coexistence
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_invalid_duplicate_v_bind() {
        let linter = create_linter();
        let result =
            linter.lint_template_rules_only(r#"<div :id="foo" :id="bar"></div>"#, "test.vue");
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_valid_dynamic_v_bind_argument() {
        let linter = create_linter();
        let result =
            linter.lint_template_rules_only(r#"<div :[id]="foo" :id="bar"></div>"#, "test.vue");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_invalid_static_and_bound_attribute() {
        let linter = create_linter();
        let result =
            linter.lint_template_rules_only(r#"<div id="foo" :id="bar"></div>"#, "test.vue");
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_invalid_bound_and_static_attribute() {
        let linter = create_linter();
        let result =
            linter.lint_template_rules_only(r#"<div :id="foo" id="bar"></div>"#, "test.vue");
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_valid_different_event_modifiers() {
        let linter = create_linter();
        let result = linter.lint_template_rules_only(
            r#"<div @keydown.left="goLeft" @keydown.right="goRight"></div>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_different_event_modifiers_multiple() {
        let linter = create_linter();
        let result = linter.lint_template_rules_only(
            r#"<div @click.stop="a" @click.prevent="b" @click.stop.prevent="c"></div>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_invalid_duplicate_event_same_modifiers() {
        let linter = create_linter();
        let result = linter
            .lint_template_rules_only(r#"<div @click.stop="a" @click.stop="b"></div>"#, "test.vue");
        assert_eq!(result.error_count, 1);
        insta::assert_debug_snapshot!(result.diagnostics);
    }

    #[test]
    fn test_invalid_duplicate_event_no_modifiers() {
        let linter = create_linter();
        let result =
            linter.lint_template_rules_only(r#"<div @click="a" @click="b"></div>"#, "test.vue");
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_invalid_duplicate_if_directive() {
        let linter = create_linter();
        let result =
            linter.lint_template_rules_only(r#"<p v-if="ok" v-if="!ok">x</p>"#, "test.vue");
        assert_eq!(result.error_count, 1);
    }
}
