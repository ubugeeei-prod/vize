//! Promise-style or callback-style `nextTick` usage.

use super::{absolute_range, collect_script_programs};
use oxc_ast::{
    AstKind,
    ast::{BindingIdentifier, BindingPattern, CallExpression, Expression, IdentifierReference},
};
use oxc_semantic::Semantic;
use oxc_span::Span;
use oxc_syntax::{node::NodeId, symbol::SymbolId};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_linter_rule::script_parses::BlockSemantic;
use vize_linter_rule::vue_next_tick::{vue_import_bindings, vue_imports};
use vize_shared_lib::{CompactString, FxHashSet};

static META: RuleMeta = RuleMeta {
    name: "vue/next-tick-style",
    description: "Enforce Promise-style nextTick usage",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// `vue/next-tick-style`; the upstream default is Promise style.
#[derive(Default)]
pub struct NextTickStyle {
    /// The accepted style; Promise style unless configured.
    pub style: NextTickPreference,
}

/// eslint-plugin-vue's `"promise"` and `"callback"` option values.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum NextTickPreference {
    /// Await the returned Promise or chain `.then` on it, with no argument.
    #[default]
    Promise,
    /// Pass exactly one argument and leave the returned Promise unused.
    Callback,
}

impl Rule for NextTickStyle {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn run_on_sfc<'a>(&self, ctx: &mut LintContext<'a>) {
        self.style.check(ctx);
    }
}

impl NextTickPreference {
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
            let (named, namespaces) = vue_import_bindings(program);
            let names = |bindings: Vec<&BindingIdentifier<'_>>| {
                bindings
                    .into_iter()
                    .map(|binding| CompactString::from(binding.name.as_str()))
                    .collect::<Vec<_>>()
            };
            imported.named.extend(names(named));
            imported.namespaces.extend(names(namespaces));
        });
        let mut findings = Vec::new();
        collect_script_programs(ctx, |program, offset, source| {
            // Every match spells `nextTick` in this block unless another block
            // imports it under a different name, so other blocks skip the pass.
            if imported.named.is_empty() && !source.contains("nextTick") && !source.contains("\\u")
            {
                return;
            }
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
    /// Parentheses and TypeScript wrappers do not change which function is called.
    fn next_tick_name(&self, call: &CallExpression<'_>) -> Option<Span> {
        match call.callee.get_inner_expression() {
            Expression::Identifier(identifier) => self
                .is_import(identifier, self.named, &self.imported.named)
                .then_some(identifier.span),
            Expression::StaticMemberExpression(member) => {
                let receiver = member.object.get_inner_expression();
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
                            declarator.init.as_ref().map(Expression::get_inner_expression),
                            Some(Expression::ThisExpression(_))
                        )
            )
    }

    /// Whether the call's Promise reaches an `await` or a `.then` access. The
    /// value is followed through parentheses, optional chains and TypeScript
    /// wrappers, which pass it on unchanged; `call["then"]` reads `then`, while
    /// `call[then]` reads whatever the variable holds.
    fn promise_is_consumed(&self, call: NodeId) -> bool {
        let nodes = self.semantic.nodes();
        let mut node = call;
        loop {
            node = nodes.parent_id(node);
            match nodes.kind(node) {
                AstKind::ParenthesizedExpression(_)
                | AstKind::ChainExpression(_)
                | AstKind::TSAsExpression(_)
                | AstKind::TSSatisfiesExpression(_)
                | AstKind::TSNonNullExpression(_)
                | AstKind::TSTypeAssertion(_) => {}
                AstKind::AwaitExpression(_) => return true,
                AstKind::StaticMemberExpression(member) => return member.property.name == "then",
                AstKind::ComputedMemberExpression(member) => {
                    return member
                        .static_property_name()
                        .is_some_and(|name| name == "then");
                }
                _ => return false,
            }
        }
    }
}

#[cfg(test)]
mod tests;
