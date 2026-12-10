//! Promise-style or callback-style `nextTick` usage.

use super::{absolute_range, collect_script_programs};
use crate::context::LintContext;
use crate::diagnostic::Severity;
use crate::linter::sfc_scripts::BlockSemantic;
use crate::rule::{Rule, RuleCategory, RuleMeta};
use crate::rules::vue_next_tick::{parent, vue_imports};
use oxc_ast::{
    AstKind,
    ast::{BindingPattern, CallExpression, Expression, IdentifierReference},
};
use oxc_semantic::Semantic;
use oxc_span::Span;
use oxc_syntax::{node::NodeId, symbol::SymbolId};
use vize_l0::{CompactString, FxHashSet};

static META: RuleMeta = RuleMeta {
    name: "vue/next-tick-style",
    description: "Enforce Promise-style nextTick usage",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// `vue/next-tick-style`; the upstream default is Promise style.
pub struct NextTickStyle;

/// `vue/next-tick-style` with eslint-plugin-vue's `"callback"` option.
pub struct NextTickCallbackStyle;

impl Rule for NextTickStyle {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn run_on_sfc<'a>(&self, ctx: &mut LintContext<'a>) {
        Style::Promise.check(ctx);
    }
}

impl Rule for NextTickCallbackStyle {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn run_on_sfc<'a>(&self, ctx: &mut LintContext<'a>) {
        Style::Callback.check(ctx);
    }
}

#[derive(Clone, Copy)]
enum Style {
    Promise,
    Callback,
}

impl Style {
    /// Whether eslint-plugin-vue reports a call for this style.
    fn rejects(self, arguments: usize, promise_is_consumed: bool) -> bool {
        match self {
            Self::Promise => arguments > 0 || !promise_is_consumed,
            Self::Callback => arguments != 1 || promise_is_consumed,
        }
    }

    fn check(self, ctx: &mut LintContext<'_>) {
        // One block may call what the other imports, so the imports of every
        // block are kept by name for the references a block leaves unresolved.
        let mut imported = ImportedNames::default();
        collect_script_programs(ctx, |program, _, _| {
            let built = BlockSemantic::of(ctx.script_semantic_of(program), program, true);
            let scoping = built.semantic.scoping();
            let (named, namespaces) = vue_imports(program);
            let names = |symbols: Vec<SymbolId>| {
                symbols
                    .into_iter()
                    .map(|symbol| CompactString::from(scoping.symbol_name(symbol)))
                    .collect::<Vec<_>>()
            };
            imported.named.extend(names(named));
            imported.namespaces.extend(names(namespaces));
        });
        let mut findings = Vec::new();
        collect_script_programs(ctx, |program, offset, _| {
            let built = BlockSemantic::of(ctx.script_semantic_of(program), program, true);
            let (named, namespaces) = vue_imports(program);
            let block = Block {
                semantic: &built.semantic,
                named: &named,
                namespaces: &namespaces,
                imported: &imported,
            };
            for node in built.semantic.nodes().iter() {
                if let AstKind::CallExpression(call) = node.kind()
                    && let Some(name) = block.next_tick_name(call)
                    && self.rejects(call.arguments.len(), block.promise_is_consumed(node.id()))
                {
                    findings.push(absolute_range(offset, name));
                }
            }
        });
        let (message, help) = match self {
            Self::Promise => (
                "Use the Promise returned by `nextTick`",
                "Await `nextTick()` or chain `.then(...)` instead of passing a callback",
            ),
            Self::Callback => (
                "Pass a callback function to `nextTick`",
                "Pass one callback instead of awaiting or chaining the returned Promise",
            ),
        };
        for finding in findings {
            ctx.warn_at_with_help(message, finding, help);
        }
    }
}

/// The local names of the `vue` imports of every script block.
#[derive(Default)]
struct ImportedNames {
    named: FxHashSet<CompactString>,
    namespaces: FxHashSet<CompactString>,
}

/// One script block, with the symbols of its own `vue` imports.
struct Block<'s, 'a> {
    semantic: &'s Semantic<'a>,
    named: &'s [SymbolId],
    namespaces: &'s [SymbolId],
    imported: &'s ImportedNames,
}

impl Block<'_, '_> {
    /// The `nextTick` or `$nextTick` identifier of a Vue `nextTick` call, which
    /// eslint-plugin-vue reports: an import from `vue`, `Vue.nextTick` or a
    /// namespace import's member, and `$nextTick` on `this` or a `this` alias.
    /// Only parentheses are looked through, as upstream sees none.
    fn next_tick_name(&self, call: &CallExpression<'_>) -> Option<Span> {
        match call.callee.without_parentheses() {
            Expression::Identifier(identifier) => self
                .is_import(identifier, self.named, &self.imported.named)
                .then_some(identifier.span),
            Expression::StaticMemberExpression(member) => {
                let receiver = member.object.without_parentheses();
                let matched = match (member.property.name.as_str(), receiver) {
                    ("$nextTick", Expression::ThisExpression(_)) => true,
                    ("$nextTick", Expression::Identifier(identifier)) => {
                        self.is_this_alias(identifier)
                    }
                    ("nextTick", Expression::Identifier(identifier)) => {
                        identifier.name == "Vue"
                            || self.is_import(
                                identifier,
                                self.namespaces,
                                &self.imported.namespaces,
                            )
                    }
                    _ => false,
                };
                matched.then_some(member.property.span)
            }
            _ => None,
        }
    }

    fn symbol(&self, identifier: &IdentifierReference<'_>) -> Option<SymbolId> {
        let reference = identifier.reference_id.get()?;
        self.semantic.scoping().get_reference(reference).symbol_id()
    }

    /// Whether `identifier` resolves to one of this block's `imports`, or to
    /// nothing here while another block imports its name.
    fn is_import(
        &self,
        identifier: &IdentifierReference<'_>,
        imports: &[SymbolId],
        other_blocks: &FxHashSet<CompactString>,
    ) -> bool {
        match self.symbol(identifier) {
            Some(symbol) => imports.contains(&symbol),
            None => other_blocks.contains(identifier.name.as_str()),
        }
    }

    /// eslint-plugin-vue's `isThis`: the only declaration of the name is
    /// `const name = this`.
    fn is_this_alias(&self, identifier: &IdentifierReference<'_>) -> bool {
        let Some(symbol) = self.symbol(identifier) else {
            return false;
        };
        let scoping = self.semantic.scoping();
        scoping.symbol_redeclarations(symbol).is_empty()
            && matches!(
                self.semantic.nodes().kind(scoping.symbol_declaration(symbol)),
                AstKind::VariableDeclarator(declarator)
                    if declarator.kind.is_const()
                        && matches!(declarator.id, BindingPattern::BindingIdentifier(_))
                        && matches!(
                            declarator.init.as_ref().map(Expression::without_parentheses),
                            Some(Expression::ThisExpression(_))
                        )
            )
    }

    /// eslint-plugin-vue's `isAwaitedPromise`: the parent of the call,
    /// parentheses aside, awaits it or reads a property that is the identifier
    /// `then`. Upstream does not check `computed`, so `call[then]` counts and
    /// `call["then"]` does not.
    fn promise_is_consumed(&self, call: NodeId) -> bool {
        let nodes = self.semantic.nodes();
        match nodes.kind(parent(nodes, call)) {
            AstKind::AwaitExpression(_) => true,
            AstKind::StaticMemberExpression(member) => member.property.name == "then",
            AstKind::ComputedMemberExpression(member) => matches!(
                member.expression.without_parentheses(),
                Expression::Identifier(property) if property.name == "then"
            ),
            _ => false,
        }
    }
}

#[cfg(test)]
mod tests;
