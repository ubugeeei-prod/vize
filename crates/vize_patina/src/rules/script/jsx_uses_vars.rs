//! vue/jsx-uses-vars
//!
//! A variable named by a JSX tag is used. ESLint's `no-unused-vars` does not
//! see JSX identifiers, so eslint-plugin-vue marks the tag's root binding.
//! Patina applies that mark when deciding whether a registered component is
//! unused.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <script setup>
//! import MyButton from './MyButton.vue'
//! </script>
//! <template><div /></template>
//! ```
//!
//! ### Valid
//! ```vue
//! <script setup>
//! import MyButton from './MyButton.vue'
//! const view = () => <MyButton />
//! </script>
//! <template><div /></template>
//! ```

use super::{ScriptRule, ScriptRuleMeta};
use crate::diagnostic::Severity;
use crate::script_pass::{NodeRule, Root, ScriptPass, TypeSyntax, Walk};
use oxc_ast::ast::{JSXElement, JSXElementName, JSXMemberExpressionObject, Program};
use oxc_ast::{AstKind, AstType};
use oxc_parser::ParserReturn;
use vize_l0::{CompactString, FxHashSet};

static META: ScriptRuleMeta = ScriptRuleMeta {
    name: "vue/jsx-uses-vars",
    description: "Treat variables used in JSX element names as used",
    default_severity: Severity::Error,
};

/// Implements the `script/jsx-uses-vars` lint rule.
pub struct JsxUsesVars;

impl ScriptRule for JsxUsesVars {
    fn meta(&self) -> &'static ScriptRuleMeta {
        &META
    }

    #[inline]
    fn uses_ast(&self) -> bool {
        true
    }

    fn check_program<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        result: &mut super::ScriptLintResult,
    ) {
        // The rule only marks JSX tag roots as used for other rules
        // (`jsx_referenced_names`); it reports nothing itself.
        let _ = (program, source, offset, result);
    }
}

/// Root bindings of JSX opening tags in the lint pass's retained script parse.
///
/// `<Foo />` and `<Foo.Bar />` contribute `Foo`. Namespaced tags and `<this.Foo />`
/// contribute nothing, matching eslint-plugin-vue.
pub(crate) fn jsx_referenced_names(parsed: &ParserReturn<'_>) -> FxHashSet<CompactString> {
    if parsed.panicked || !parsed.diagnostics.is_empty() {
        return FxHashSet::default();
    }
    referenced_in_program(&parsed.program)
}

fn referenced_in_program(program: &Program<'_>) -> FxHashSet<CompactString> {
    let visitor = JsxUseVisitor {
        names: FxHashSet::default(),
    };
    ScriptPass::walk(visitor, Root::Program(program))
        .map(|(visitor, _)| visitor.names)
        .unwrap_or_default()
}

pub(crate) struct JsxUseVisitor {
    names: FxHashSet<CompactString>,
}

impl<'a> JsxUseVisitor {
    fn on_jsx_element(&mut self, element: &JSXElement<'a>) {
        if let Some(name) = root_binding(&element.opening_element.name) {
            self.names.insert(CompactString::new(name));
        }
    }
}

impl<'a> NodeRule<'a> for JsxUseVisitor {
    const ENTER: &'static [AstType] = &[AstType::JSXElement];
    const TYPES: TypeSyntax = TypeSyntax::RuntimeOnly;

    fn enter(&mut self, kind: AstKind<'a>, _result: &mut super::ScriptLintResult) -> Walk {
        if let AstKind::JSXElement(it) = kind {
            self.on_jsx_element(it);
        }
        Walk::Children
    }
}

fn root_binding<'a>(name: &'a JSXElementName<'a>) -> Option<&'a str> {
    match name {
        JSXElementName::Identifier(identifier) => Some(identifier.name.as_str()),
        JSXElementName::IdentifierReference(identifier) => Some(identifier.name.as_str()),
        JSXElementName::MemberExpression(expression) => member_root(&expression.object),
        JSXElementName::NamespacedName(_) | JSXElementName::ThisExpression(_) => None,
    }
}

fn member_root<'a>(object: &'a JSXMemberExpressionObject<'a>) -> Option<&'a str> {
    match object {
        JSXMemberExpressionObject::IdentifierReference(identifier) => {
            Some(identifier.name.as_str())
        }
        JSXMemberExpressionObject::MemberExpression(expression) => member_root(&expression.object),
        JSXMemberExpressionObject::ThisExpression(_) => None,
    }
}

#[cfg(test)]
mod tests;
