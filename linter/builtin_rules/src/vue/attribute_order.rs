//! vue/attribute-order
//!
//! Enforce a consistent order of attributes on elements.
//!
//! Following the Vue.js style guide recommendation, attributes should be
//! ordered as follows:
//!
//! 1. Definition: `is`
//! 2. List Rendering: `v-for`
//! 3. Conditionals: `v-if`, `v-else-if`, `v-else`, `v-show`, `v-cloak`
//! 4. Render Modifiers: `v-pre`, `v-once`
//! 5. Global Awareness: `id`
//! 6. Unique Attributes: `ref`, `key`, and slots: `v-slot`, `slot`
//! 7. Two-Way Binding: `v-model`
//! 8. Other Directives: custom directives, `slot-scope`
//! 9. Other Attributes: other bound/unbound attributes
//! 10. Events: `v-on`, `@`
//! 11. Content: `v-html`, `v-text`
//!
//! ## Options
//!
//! eslint-plugin-vue's `vue/attributes-order` options, under the same names:
//! `order` (groups, or arrays of groups that share a position; groups left
//! out are not checked), `alphabetical`, `sortLineLength` and
//! `ignoreVBindObject`.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <div @click="onClick" v-if="show" id="main"></div>
//! ```
//!
//! ### Valid
//! ```vue
//! <div v-if="show" id="main" @click="onClick"></div>
//! ```

use vize_ast::{ElementNode, ExpressionNode, PropNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_shared_lib::String;

static META: RuleMeta = RuleMeta {
    name: "vue/attribute-order",
    description: "Enforce a consistent order of attributes",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// One eslint-plugin-vue attribute group. `OTHER_ATTR` is the configuration
/// alias for the three `Attr*` groups.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AttributeGroup {
    /// `DEFINITION`: `is`, `v-is`.
    Definition,
    /// `LIST_RENDERING`: `v-for`.
    ListRendering,
    /// `CONDITIONALS`: `v-if`, `v-else-if`, `v-else`, `v-show`, `v-cloak`.
    Conditionals,
    /// `RENDER_MODIFIERS`: `v-once`, `v-pre`.
    RenderModifiers,
    /// `GLOBAL`: `id`.
    Global,
    /// `UNIQUE`: `ref`, `key`.
    Unique,
    /// `SLOT`: `v-slot`, `slot`.
    Slot,
    /// `TWO_WAY_BINDING`: `v-model`.
    TwoWayBinding,
    /// `OTHER_DIRECTIVES`: custom directives, `slot-scope`.
    OtherDirectives,
    /// `ATTR_DYNAMIC`: other `v-bind` attributes.
    AttrDynamic,
    /// `ATTR_STATIC`: other static attributes.
    AttrStatic,
    /// `ATTR_SHORTHAND_BOOL`: other static attributes without a value.
    AttrShorthandBool,
    /// `EVENTS`: `v-on`.
    Events,
    /// `CONTENT`: `v-html`, `v-text`.
    Content,
}

const GROUP_COUNT: usize = 14;

/// The configured rule: a position per group (`None` is unchecked) and the
/// tie-breakers among attributes that share a position.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConfiguredAttributeOrder {
    positions: [Option<u8>; GROUP_COUNT],
    alphabetical: bool,
    sort_line_length: bool,
    ignore_v_bind_object: bool,
}

/// The style guide order eslint-plugin-vue uses without an `order` option.
const DEFAULT_POSITIONS: [Option<u8>; GROUP_COUNT] = [
    Some(0),
    Some(1),
    Some(2),
    Some(3),
    Some(4),
    Some(5),
    Some(5),
    Some(6),
    Some(7),
    Some(8),
    Some(8),
    Some(8),
    Some(9),
    Some(10),
];

const DEFAULT: ConfiguredAttributeOrder = ConfiguredAttributeOrder {
    positions: DEFAULT_POSITIONS,
    alphabetical: false,
    sort_line_length: false,
    ignore_v_bind_object: false,
};

impl Default for ConfiguredAttributeOrder {
    fn default() -> Self {
        DEFAULT
    }
}

impl ConfiguredAttributeOrder {
    /// Build the rule from an `order` (positions in list order; `None` keeps
    /// the default order) and the three upstream flags.
    pub fn new<'g>(
        order: Option<impl IntoIterator<Item = impl IntoIterator<Item = &'g AttributeGroup>>>,
        alphabetical: bool,
        sort_line_length: bool,
        ignore_v_bind_object: bool,
    ) -> Self {
        let positions = match order {
            None => DEFAULT_POSITIONS,
            Some(order) => {
                let mut positions = [None; GROUP_COUNT];
                for (position, groups) in order.into_iter().enumerate() {
                    let position = u8::try_from(position).unwrap_or(u8::MAX);
                    for group in groups {
                        if let Some(slot) = positions.get_mut(*group as usize) {
                            *slot = Some(position);
                        }
                    }
                }
                positions
            }
        };
        Self {
            positions,
            alphabetical,
            sort_line_length,
            ignore_v_bind_object,
        }
    }

    fn position(&self, group: AttributeGroup) -> Option<u8> {
        self.positions.get(group as usize).copied().flatten()
    }

    fn check<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        let props = &element.props;
        if props.len() < 2 {
            return;
        }
        let template = element.tag == "template";
        let mut previous: Option<(u8, &PropNode<'a>)> = None;
        // (index of the next non-spread binding, its position)
        let mut next_binding = (0, None);
        for (index, prop) in props.iter().enumerate() {
            // Vue 3 spread precedence prevents moving an adjacent binding.
            // Skip only that spread; earlier ordering still constrains later props.
            if ignored_object_binding(props, index)
                || (self.ignore_v_bind_object && is_object_binding(prop))
            {
                continue;
            }
            let position = if is_object_binding(prop) {
                // An isolated spread shares the next non-spread binding's
                // position. Cache the lookahead to scan each prop at most once.
                if next_binding.0 <= index {
                    next_binding = props
                        .iter()
                        .enumerate()
                        .skip(index + 1)
                        .find(|(_, next)| is_attribute_or_binding(next) && !is_object_binding(next))
                        .map_or((props.len(), None), |(index, next)| {
                            (index, Some(self.position(group(next, template))))
                        });
                }
                next_binding
                    .1
                    .unwrap_or_else(|| self.position(AttributeGroup::AttrDynamic))
            } else {
                self.position(group(prop, template))
            };
            let Some(position) = position else {
                continue;
            };
            let valid = previous.is_none_or(|(previous_position, previous)| {
                previous_position < position
                    || (previous_position == position
                        && self.tie_in_order(ctx, template, previous, prop))
            });
            if valid {
                previous = Some((position, prop));
                continue;
            }
            let loc = match prop {
                PropNode::Attribute(attr) => &attr.loc,
                PropNode::Directive(dir) => &dir.loc,
            };
            ctx.warn_with_help(
                ctx.t("vue/attribute-order.message"),
                loc,
                ctx.t("vue/attribute-order.help"),
            );
        }
    }

    /// Whether `current` may follow `previous` at the same position.
    fn tie_in_order(
        &self,
        ctx: &LintContext<'_>,
        template: bool,
        previous: &PropNode<'_>,
        current: &PropNode<'_>,
    ) -> bool {
        if self.sort_line_length {
            let (before, after) = (utf16_length(ctx, previous), utf16_length(ctx, current));
            if before != after {
                return before < after;
            }
        }
        if !self.alphabetical {
            return true;
        }
        let (before, after) = (sort_name(previous, template), sort_name(current, template));
        if before == after {
            return !is_bind(previous) || is_bind(current);
        }
        before.encode_utf16().lt(after.encode_utf16())
    }
}

/// The eslint-plugin-vue group of one attribute.
fn group(prop: &PropNode<'_>, template: bool) -> AttributeGroup {
    match prop {
        PropNode::Attribute(attr) => match attr.name {
            "is" => AttributeGroup::Definition,
            "id" => AttributeGroup::Global,
            "ref" | "key" => AttributeGroup::Unique,
            "slot" => AttributeGroup::Slot,
            // Vue 2 scoped-slot attributes are directives to the template parser.
            "slot-scope" => AttributeGroup::OtherDirectives,
            "scope" if template => AttributeGroup::OtherDirectives,
            _ if attr.value.is_none() => AttributeGroup::AttrShorthandBool,
            _ => AttributeGroup::AttrStatic,
        },
        PropNode::Directive(dir) => match dir.name {
            "for" => AttributeGroup::ListRendering,
            "if" | "else-if" | "else" | "show" | "cloak" => AttributeGroup::Conditionals,
            "pre" | "once" => AttributeGroup::RenderModifiers,
            "model" => AttributeGroup::TwoWayBinding,
            "on" => AttributeGroup::Events,
            "html" | "text" => AttributeGroup::Content,
            // A bare `#` is an ordinary attribute in the pinned
            // vue-eslint-parser, unlike `#default` and `v-slot`.
            // Relief retains the prefix, so named slots need the arg check.
            "slot" if dir.raw_name == Some("#") && dir.arg.is_none() => {
                if dir.exp.is_none() {
                    AttributeGroup::AttrShorthandBool
                } else {
                    AttributeGroup::AttrStatic
                }
            }
            "slot" => AttributeGroup::Slot,
            "is" => AttributeGroup::Definition,
            "bind" => match static_argument(dir.arg.as_ref()) {
                Some("is") => AttributeGroup::Definition,
                Some("id") => AttributeGroup::Global,
                Some("key" | "ref") => AttributeGroup::Unique,
                Some("slot" | "slot-scope") => AttributeGroup::Slot,
                _ => AttributeGroup::AttrDynamic,
            },
            _ => AttributeGroup::OtherDirectives,
        },
    }
}

fn static_argument<'a>(arg: Option<&ExpressionNode<'a>>) -> Option<&'a str> {
    match arg? {
        ExpressionNode::Simple(simple) if simple.is_static => Some(simple.content),
        _ => None,
    }
}

fn is_bind(prop: &PropNode<'_>) -> bool {
    matches!(prop, PropNode::Directive(dir) if dir.name == "bind")
}

/// eslint-plugin-vue's sort name: the attribute name, a binding's argument,
/// or `v-<name>[:<argument>][.<modifier>...]` for other directives,
/// including the Vue 2 scoped-slot attributes the template parser reads as
/// directives.
fn sort_name(prop: &PropNode<'_>, template: bool) -> String {
    let mut name = String::default();
    match prop {
        PropNode::Attribute(attr) => {
            if attr.name == "slot-scope" || (template && attr.name == "scope") {
                name.push_str("v-");
            }
            name.push_str(attr.name);
        }
        PropNode::Directive(dir) => {
            let argument = |name: &mut String| match dir.arg.as_ref() {
                Some(ExpressionNode::Simple(simple)) if simple.is_static => {
                    name.push_str(simple.content);
                }
                Some(ExpressionNode::Simple(simple)) => {
                    name.push('[');
                    name.push_str(simple.content);
                    name.push(']');
                }
                Some(ExpressionNode::Compound(_)) | None => {}
            };
            if dir.name == "bind" {
                argument(&mut name);
                return name;
            }
            name.push_str("v-");
            name.push_str(dir.name);
            if dir.arg.is_some() {
                name.push(':');
                argument(&mut name);
            }
            for modifier in dir.modifiers.iter() {
                name.push('.');
                name.push_str(modifier.content);
            }
        }
    }
    name
}

fn utf16_length(ctx: &LintContext<'_>, prop: &PropNode<'_>) -> usize {
    let span = match prop {
        PropNode::Attribute(attr) => attr.loc.span,
        PropNode::Directive(dir) => dir.loc.span,
    };
    ctx.source
        .get(span.start as usize..span.end as usize)
        .map_or(0, |text| text.encode_utf16().count())
}

fn is_object_binding(prop: &PropNode<'_>) -> bool {
    matches!(prop, PropNode::Directive(dir) if dir.name == "bind" && dir.arg.is_none())
}

fn is_object_listener(prop: &PropNode<'_>) -> bool {
    matches!(prop, PropNode::Directive(dir) if dir.name == "on" && dir.arg.is_none())
}

fn is_attribute_or_binding(prop: &PropNode<'_>) -> bool {
    matches!(prop, PropNode::Attribute(_))
        || matches!(prop, PropNode::Directive(dir) if matches!(dir.name, "bind" | "model")
            || (dir.name == "slot" && dir.raw_name == Some("#") && dir.arg.is_none()))
}

fn ignored_object_binding(props: &[PropNode<'_>], index: usize) -> bool {
    props.get(index).is_some_and(is_object_binding)
        && (index + 1 == props.len()
            || index
                .checked_sub(1)
                .and_then(|previous| props.get(previous))
                .is_some_and(is_object_listener)
            || props.get(index + 1).is_some_and(is_object_listener)
            || index
                .checked_sub(1)
                .and_then(|previous| props.get(previous))
                .is_some_and(is_attribute_or_binding)
            || props.get(index + 1).is_some_and(is_attribute_or_binding))
}

/// Implements the `vue/attribute-order` lint rule in the style guide order.
pub struct AttributeOrder;

impl Rule for AttributeOrder {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::ELEMENT
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        DEFAULT.check(ctx, element);
    }
}

impl Rule for ConfiguredAttributeOrder {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::ELEMENT
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        self.check(ctx, element);
    }
}

#[cfg(test)]
mod tests;
