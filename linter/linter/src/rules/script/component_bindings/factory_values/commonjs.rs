//! A namespace is provenance only while its local aliases cannot replace it.

use oxc_ast::{
    AstKind,
    ast::{BindingPattern, CallExpression, Expression},
};
use oxc_semantic::Semantic;
use oxc_span::GetSpan;
use oxc_syntax::{node::NodeId, operator::UnaryOperator, symbol::SymbolId};
use vize_shared_lib::FxHashSet;

use super::super::ComponentBindings;

pub(super) fn required_module<'a>(
    semantic: &Semantic<'a>,
    call: &'a CallExpression<'a>,
) -> Option<&'a str> {
    let Expression::Identifier(identifier) = call.callee.get_inner_expression() else {
        return None;
    };
    let reference = identifier.reference_id.get()?;
    if identifier.name != "require"
        || semantic
            .scoping()
            .get_reference(reference)
            .symbol_id()
            .is_some()
        || call.optional
        || call.arguments.len() != 1
    {
        return None;
    }
    match call
        .arguments
        .first()?
        .as_expression()?
        .get_inner_expression()
    {
        Expression::StringLiteral(source) => Some(source.value.as_str()),
        _ => None,
    }
}

impl<'a> ComponentBindings<'_, 'a> {
    pub(super) fn commonjs_module_is_stable(&mut self, source: &'a str) -> bool {
        if self.commonjs_scanned {
            return self.commonjs_safety.get(source) == Some(&true);
        }
        self.commonjs_scanned = true;
        let references = self
            .semantic
            .scoping()
            .root_unresolved_references()
            .get("require")
            .map(|references| references.iter().copied().collect::<Vec<_>>())
            .unwrap_or_default();
        let mut stable_require = !references.is_empty();
        for id in references {
            let reference = self.semantic.scoping().get_reference(id);
            if !reference.is_value() {
                continue;
            }
            if reference.is_write() {
                stable_require = false;
                break;
            }
            let node = unwrapped_node(self.semantic, reference.node_id());
            if is_resolution_read(self.semantic, node) {
                continue;
            }
            let AstKind::CallExpression(call) = self.semantic.nodes().parent_kind(node) else {
                stable_require = false;
                break;
            };
            let Some(module) = required_module(self.semantic, call) else {
                stable_require = false;
                break;
            };
            let stable = self.namespace_read_is_stable(call.node_id.get());
            self.commonjs_safety
                .entry(module)
                .and_modify(|previous| *previous &= stable)
                .or_insert(stable);
        }
        if !stable_require {
            self.commonjs_safety
                .values_mut()
                .for_each(|stable| *stable = false);
        }
        self.commonjs_safety.get(source) == Some(&true)
    }

    pub(super) fn namespace_is_stable(&mut self, symbol: SymbolId) -> bool {
        if let Some(stable) = self.namespace_safety.get(&symbol) {
            return *stable;
        }
        let mut pending = vec![symbol];
        let mut seen = FxHashSet::default();
        let mut stable = true;
        while let Some(symbol) = pending.pop() {
            if !seen.insert(symbol) {
                continue;
            }
            match self.namespace_safety.get(&symbol) {
                Some(false) => {
                    stable = false;
                    break;
                }
                Some(true) => continue,
                None => {}
            }
            let references: Vec<_> = self
                .semantic
                .symbol_references(symbol)
                .filter(|reference| reference.is_value())
                .map(|reference| (reference.node_id(), reference.is_write()))
                .collect();
            for (node, write) in references {
                if write || !self.namespace_use(node, &mut pending) {
                    stable = false;
                    break;
                }
            }
            if !stable {
                break;
            }
        }
        for symbol in seen {
            self.namespace_safety.insert(symbol, stable);
        }
        stable
    }

    fn namespace_read_is_stable(&mut self, node: NodeId) -> bool {
        let mut pending = Vec::new();
        self.namespace_use(node, &mut pending)
            && pending
                .into_iter()
                .all(|symbol| self.namespace_is_stable(symbol))
    }

    fn namespace_use(&self, node: NodeId, pending: &mut Vec<SymbolId>) -> bool {
        let node = unwrapped_node(self.semantic, node);
        let nodes = self.semantic.nodes();
        match nodes.parent_kind(node) {
            AstKind::VariableDeclarator(declaration)
                if declaration
                    .init
                    .as_ref()
                    .is_some_and(|init| init.span() == nodes.kind(node).span()) =>
            {
                match &declaration.id {
                    BindingPattern::ObjectPattern(_) => true,
                    BindingPattern::BindingIdentifier(binding) => {
                        let Some(symbol) = binding.symbol_id.get() else {
                            return false;
                        };
                        if self.stable_initializer(symbol).is_none() {
                            return false;
                        }
                        pending.push(symbol);
                        true
                    }
                    _ => false,
                }
            }
            AstKind::StaticMemberExpression(member)
                if member.object.span() == nodes.kind(node).span() =>
            {
                !member_is_written(self.semantic, member.node_id.get())
            }
            AstKind::ComputedMemberExpression(member)
                if member.object.span() == nodes.kind(node).span() =>
            {
                !member_is_written(self.semantic, member.node_id.get())
            }
            AstKind::ExpressionStatement(_) => true,
            _ => false,
        }
    }
}

fn is_resolution_read(semantic: &Semantic<'_>, node: NodeId) -> bool {
    let nodes = semantic.nodes();
    let parent = nodes.parent_node(node);
    let resolve = match parent.kind() {
        AstKind::StaticMemberExpression(member) => {
            member.object.span() == nodes.kind(node).span() && member.property.name == "resolve"
        }
        AstKind::ComputedMemberExpression(member) => {
            member.object.span() == nodes.kind(node).span()
                && matches!(member.expression.get_inner_expression(),Expression::StringLiteral(key) if key.value=="resolve")
        }
        _ => false,
    };
    if !resolve {
        return false;
    }
    let member = unwrapped_node(semantic, parent.id());
    matches!(nodes.parent_kind(member),AstKind::CallExpression(call) if call.callee.span()==nodes.kind(member).span())
}

fn unwrapped_node(semantic: &Semantic<'_>, mut node: NodeId) -> NodeId {
    loop {
        let parent = semantic.nodes().parent_node(node);
        match parent.kind() {
            AstKind::ParenthesizedExpression(_)
            | AstKind::TSAsExpression(_)
            | AstKind::TSSatisfiesExpression(_)
            | AstKind::TSNonNullExpression(_)
            | AstKind::TSTypeAssertion(_)
            | AstKind::TSInstantiationExpression(_) => node = parent.id(),
            _ => return node,
        }
    }
}

fn member_is_written(semantic: &Semantic<'_>, node: NodeId) -> bool {
    let node = unwrapped_node(semantic, node);
    let span = semantic.nodes().kind(node).span();
    for ancestor in semantic.nodes().ancestors(node) {
        match ancestor.kind() {
            AstKind::AssignmentExpression(assignment) => {
                let target = assignment.left.span();
                return target.start <= span.start && span.end <= target.end;
            }
            AstKind::ForOfStatement(statement) => {
                let target = statement.left.span();
                return target.start <= span.start && span.end <= target.end;
            }
            AstKind::ForInStatement(statement) => {
                let target = statement.left.span();
                return target.start <= span.start && span.end <= target.end;
            }
            AstKind::UpdateExpression(_) => return true,
            AstKind::UnaryExpression(unary) => return unary.operator == UnaryOperator::Delete,
            AstKind::VariableDeclarator(_)
            | AstKind::CallExpression(_)
            | AstKind::ExpressionStatement(_) => return false,
            _ => {}
        }
    }
    false
}
