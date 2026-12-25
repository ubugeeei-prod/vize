//! Prop-name scope for the template walk of `vue/no-mutating-props`.

use vize_ast::{DirectiveNode, ExpressionNode};
use vize_shared_lib::{FxHashSet, String, ToCompactString};

use super::mutation_targets::{MutationTargetKind, prop_mutation_target_kind};

/// What the walk needs to decide whether a template mutation targets a prop.
pub(super) struct PropScope<'names> {
    pub(super) prop_names: &'names FxHashSet<&'names str>,
    /// The local `defineProps` initializes, when the component keeps one.
    pub(super) props_object: Option<&'names str>,
    /// Names bound by an enclosing `v-for` alias or slot variable, which
    /// shadow a prop of the same name for the duration of that subtree.
    ///
    /// Collected as bare identifier tokens out of the alias / slot expression
    /// rather than by parsing the binding pattern, so a destructuring pattern
    /// contributes every name it mentions — including a renamed source key
    /// (`v-slot="{ msg: label }"` shadows both `msg` and `label`). That
    /// over-collects, which only ever *suppresses* a report, the safe
    /// direction for evidence that creates findings.
    pub(super) shadowed: Vec<String>,
    /// Template offsets of the two-way bindings the scoped walk has judged, so
    /// the raw-text fallback does not judge them again without their scope.
    pub(super) two_way_starts: Vec<u32>,
}

impl PropScope<'_> {
    pub(super) fn mutation_kind(&self, target: &str) -> Option<MutationTargetKind> {
        let target = target.trim();
        if self.shadowed.iter().any(|name| {
            let name = name.as_str();
            target == name || target.strip_prefix(name).is_some_and(starts_member)
        }) {
            return None;
        }
        prop_mutation_target_kind(target, self.prop_names, self.props_object)
    }
}

fn starts_member(rest: &str) -> bool {
    rest.starts_with('.') || rest.starts_with('[') || rest.starts_with("?.")
}

/// Push the value / key / index aliases of a `v-for` directive.
///
/// The parsed aliases are preferred, then the aliases split from the raw
/// expression, so the iterated prop stays a prop inside its own loop. Only a
/// `v-for` that cannot be split falls back to every identifier token.
pub(super) fn push_for_aliases(directive: &DirectiveNode<'_>, out: &mut Vec<String>, source: &str) {
    if let Some(parsed) = directive.for_parse_result.as_ref() {
        for alias in [
            parsed.value.as_ref(),
            parsed.key.as_ref(),
            parsed.index.as_ref(),
        ]
        .into_iter()
        .flatten()
        {
            push_identifier_tokens(expression_source(alias, source), out);
        }
        return;
    }
    let Some(exp) = directive.exp.as_ref() else {
        return;
    };
    let exp = expression_source(exp, source);
    if let Some(parsed) = vize_semantic::drawer::parse_v_for_scope_expression(exp) {
        out.extend(parsed.value_bindings);
        out.extend(parsed.key_alias);
        out.extend(parsed.index_alias);
        return;
    }
    push_identifier_tokens(exp, out);
}

pub(super) fn expression_source<'a>(exp: &'a ExpressionNode<'a>, source: &'a str) -> &'a str {
    match exp {
        ExpressionNode::Simple(simple) => simple.content,
        ExpressionNode::Compound(compound) => compound.loc.span.slice(source),
    }
}

/// Push every identifier-shaped token of `source` onto `out`.
///
/// Used for `v-for` aliases and slot variables, where the binding may be a
/// destructuring pattern. See [`PropScope::shadowed`] for why over-collecting
/// is the correct direction here.
pub(super) fn push_identifier_tokens(source: &str, out: &mut Vec<String>) {
    let bytes = source.as_bytes();
    let mut index = 0;
    while let Some(&byte) = bytes.get(index) {
        if !is_identifier_start(byte) {
            index += 1;
            continue;
        }
        let start = index;
        while bytes.get(index).copied().is_some_and(is_identifier_byte) {
            index += 1;
        }
        if let Some(token) = source.get(start..index) {
            out.push(String::new(token));
        }
    }
}

#[inline]
fn is_identifier_start(byte: u8) -> bool {
    byte.is_ascii_alphabetic() || byte == b'_' || byte == b'$'
}

#[inline]
fn is_identifier_byte(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'$'
}

/// Resolve component props from the existing bindings facts and Options
/// descriptor, preserving lexical setup shadowing before adding instance props.
pub(super) fn template_props(
    analysis: &vize_semantic::Croquis,
) -> Option<(FxHashSet<String>, Option<String>)> {
    use vize_ast::BindingType;
    use vize_semantic::facts::{Bindings, BindingsTable, CroquisFacts};

    let mut names: FxHashSet<String> = FxHashSet::default();
    for prop in analysis.macros.props() {
        names.insert(prop.name.to_compact_string());
    }
    if let Some(options) = analysis.options_descriptor.as_ref() {
        for prop in options.members_in(vize_semantic::OptionGroup::Props) {
            names.insert(prop.name.to_compact_string());
        }
    }
    let mut facts = CroquisFacts::new(analysis);
    let prepared = facts.prepare::<super::NoMutatingProps>();
    let bindings = prepared.get::<Bindings>().ok()?;
    for (name, binding_type) in bindings.typed() {
        if matches!(binding_type, BindingType::Props | BindingType::PropsAliased) {
            names.insert(name.to_compact_string());
        } else {
            names.remove(name);
        }
    }
    // The macro records its own local, so an unrelated binding that is merely
    // named `props` is not mistaken for the props object.
    let props_object = analysis
        .macros
        .props_object_local()
        .map(ToCompactString::to_compact_string);
    Some((names, props_object))
}
