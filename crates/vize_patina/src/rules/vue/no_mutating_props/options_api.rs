//! The configured rule's ordinary-script callback; no separate rule registration.

mod component;
mod mutations;
mod targets;
#[cfg(test)]
mod tests;

use super::{META, NoMutatingPropsOptions};
use crate::rules::script::{ScriptLintResult, ScriptRule, ScriptRuleMeta, SfcScriptContext};
use oxc_ast::ast::{
    CallExpression, Declaration, ExportDefaultDeclarationKind, Expression,
    ImportDeclarationSpecifier, ObjectExpression, Program, Statement,
};

// Trait metadata projects the canonical rule metadata; it is never registered.
static SCRIPT_META: ScriptRuleMeta = ScriptRuleMeta {
    name: META.name,
    description: META.description,
    default_severity: META.default_severity,
};

#[derive(Default)]
pub(super) struct OptionsApiScript(NoMutatingPropsOptions);

impl From<NoMutatingPropsOptions> for OptionsApiScript {
    fn from(options: NoMutatingPropsOptions) -> Self {
        Self(options)
    }
}

impl std::ops::Deref for OptionsApiScript {
    type Target = NoMutatingPropsOptions;

    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl ScriptRule for OptionsApiScript {
    fn meta(&self) -> &'static ScriptRuleMeta {
        &SCRIPT_META
    }

    fn uses_ast(&self) -> bool {
        true
    }

    fn runs_on_script_setup(&self) -> bool {
        false
    }

    fn check_program<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        result: &mut ScriptLintResult,
    ) {
        self.check_options(program, source, offset, false, result);
    }

    fn check_program_with_sfc<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        sfc: SfcScriptContext<'_>,
        result: &mut ScriptLintResult,
    ) {
        if !sfc.is_sfc || sfc.is_script_setup {
            return;
        }
        self.check_options(program, source, offset, true, result);
    }
}

impl OptionsApiScript {
    fn check_options<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        allow_default: bool,
        result: &mut ScriptLintResult,
    ) {
        let context_suffix = if allow_default { " in <script>" } else { "" };
        let previous = result.diagnostics.len();
        for options in component_options(program, allow_default) {
            let props = component::prop_names(options);
            if props.is_empty() {
                continue;
            }
            let allow_object_assign = !mutations::has_object_binding(program);
            component::visit_instance_functions(options, |function| {
                mutations::check(
                    function,
                    &props,
                    self.shallow_only,
                    allow_object_assign,
                    offset,
                    context_suffix,
                    result,
                );
            });
            if let Some(setup) = component::setup_function(options) {
                for mutation in
                    super::script_mutations::find_setup_parameter_mutations(source, program, setup)
                {
                    if self.shallow_only
                        && matches!(
                            mutation.kind,
                            super::script_mutations::ScriptPropMutationKind::Deep
                        )
                    {
                        continue;
                    }
                    result.add_diagnostic(
                        crate::diagnostic::LintDiagnostic::error(
                            META.name,
                            vize_l0::cstr!(
                                "Unexpected mutation of prop '{}'{}",
                                mutation.target,
                                context_suffix
                            ),
                            offset as u32 + mutation.span.start,
                            offset as u32 + mutation.span.end,
                        )
                        .with_help(
                            "Use a local ref or emit an event instead of mutating props directly",
                        ),
                    );
                }
            }
        }
        if let Some(diagnostics) = result.diagnostics.get_mut(previous..) {
            diagnostics.sort_unstable_by_key(|diagnostic| (diagnostic.start, diagnostic.end));
        }
    }
}

fn component_options<'a>(
    program: &'a Program<'a>,
    allow_default: bool,
) -> Vec<&'a ObjectExpression<'a>> {
    let mut options = Vec::new();
    for statement in &program.body {
        if !allow_default {
            let declaration = match statement {
                Statement::VariableDeclaration(declaration) => Some(declaration.as_ref()),
                Statement::ExportNamedDeclaration(export) => match export.declaration.as_ref() {
                    Some(Declaration::VariableDeclaration(declaration)) => {
                        Some(declaration.as_ref())
                    }
                    _ => None,
                },
                _ => None,
            };
            if let Some(declaration) = declaration {
                for declarator in &declaration.declarations {
                    if let Some(Expression::CallExpression(call)) = declarator
                        .init
                        .as_ref()
                        .map(Expression::get_inner_expression)
                        && let Some(object) = component_call(program, call)
                    {
                        options.push(object);
                    }
                }
            }
        }
        let Statement::ExportDefaultDeclaration(export) = statement else {
            continue;
        };
        match &export.declaration {
            ExportDefaultDeclarationKind::ObjectExpression(object) if allow_default => {
                options.push(object.as_ref())
            }
            ExportDefaultDeclarationKind::CallExpression(call) => {
                if let Some(object) = component_call(program, call) {
                    options.push(object);
                }
            }
            _ => {}
        }
    }
    options
}

fn component_call<'a>(
    program: &Program<'_>,
    call: &'a CallExpression<'a>,
) -> Option<&'a ObjectExpression<'a>> {
    if !imported_define_component(program, &call.callee) {
        return None;
    }
    match call
        .arguments
        .first()?
        .as_expression()?
        .get_inner_expression()
    {
        Expression::ObjectExpression(object) => Some(object.as_ref()),
        _ => None,
    }
}

fn imported_define_component(program: &Program<'_>, callee: &Expression<'_>) -> bool {
    let callee = callee.get_inner_expression();
    if let Expression::Identifier(identifier) = callee {
        return imported_vue_local(program, identifier.name.as_str(), false);
    }
    let Some(member) = callee.as_member_expression() else {
        return false;
    };
    if member.static_property_name() != Some("defineComponent") {
        return false;
    }
    let Expression::Identifier(namespace) = member.object().get_inner_expression() else {
        return false;
    };
    imported_vue_local(program, namespace.name.as_str(), true)
}

fn imported_vue_local(program: &Program<'_>, local: &str, namespace: bool) -> bool {
    program.body.iter().any(|statement| {
        let Statement::ImportDeclaration(import) = statement else {
            return false;
        };
        import.source.value == "vue"
            && !import.import_kind.is_type()
            && import
                .specifiers
                .iter()
                .flatten()
                .any(|specifier| match specifier {
                    ImportDeclarationSpecifier::ImportSpecifier(specifier) if !namespace => {
                        !specifier.import_kind.is_type()
                            && specifier.local.name == local
                            && specifier.imported.name() == "defineComponent"
                    }
                    ImportDeclarationSpecifier::ImportNamespaceSpecifier(specifier)
                        if namespace =>
                    {
                        specifier.local.name == local
                    }
                    _ => false,
                })
    })
}
