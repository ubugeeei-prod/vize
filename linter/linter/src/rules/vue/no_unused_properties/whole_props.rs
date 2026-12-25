//! Inspect only expressions whose token scan encountered `$props`.
//! The retained AST distinguishes a named read from forwarding, including
//! through parentheses and comments. A computed read may use any prop.
use oxc_ast::ast::{Expression, IdentifierReference, StaticMemberExpression};
use oxc_ast_visit::{Visit, walk::walk_static_member_expression};
use vize_shared_lib::{CompactString, FxHashSet};

pub(super) const PROPS_OBJECT: &str = "$props";

/// Push the props `expression` reads: a named `$props.msg` reads `msg`, any
/// other `$props` read records [`PROPS_OBJECT`], which uses every prop.
///
/// Without a retained parse (multi-statement handlers, `v-for` sources,
/// unparseable expressions) every `$props` counts as a whole read. That only
/// suppresses findings, the safe direction for this rule.
pub(super) fn collect_props(
    expression: Option<&Expression<'_>>,
    names: &mut FxHashSet<CompactString>,
) {
    match expression {
        Some(expression) => Reads(names).visit_expression(expression),
        None => {
            names.insert(CompactString::new(PROPS_OBJECT));
        }
    }
}

struct Reads<'a>(&'a mut FxHashSet<CompactString>);

fn is_props_object(expr: &Expression<'_>) -> bool {
    match expr.get_inner_expression() {
        Expression::Identifier(id) => id.name == PROPS_OBJECT,
        Expression::StaticMemberExpression(member) => is_this_props(member),
        _ => false,
    }
}

fn is_this_props(member: &StaticMemberExpression<'_>) -> bool {
    member.property.name == PROPS_OBJECT
        && matches!(
            member.object.get_inner_expression(),
            Expression::ThisExpression(_)
        )
}

impl<'a> Visit<'a> for Reads<'_> {
    fn visit_identifier_reference(&mut self, id: &IdentifierReference<'a>) {
        if id.name == PROPS_OBJECT {
            self.0.insert(CompactString::new(PROPS_OBJECT));
        }
    }

    fn visit_static_member_expression(&mut self, member: &StaticMemberExpression<'a>) {
        if is_props_object(&member.object) {
            // Stop here so the object itself isn't counted as another read.
            self.0
                .insert(CompactString::new(member.property.name.as_str()));
        } else if is_this_props(member) {
            self.0.insert(CompactString::new(PROPS_OBJECT));
        } else {
            walk_static_member_expression(self, member);
        }
    }
}
