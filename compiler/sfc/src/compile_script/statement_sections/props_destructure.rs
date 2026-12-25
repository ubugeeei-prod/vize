//! Ordinary JavaScript destructures keep their declaration and evaluation order.
//! Only the macro call is replaced; copied text retains its authored provenance.

use oxc_ast::ast::{BindingPattern, CallExpression, Expression, Statement};
use vize_carton::{FxHashSet, String};

use super::{is_macro_call, unwrap_call_expression};
use crate::module_map::Runs;

fn retained_call<'a, 's, const REACTIVE: bool>(
    pattern: &BindingPattern<'a>,
    init: &'s Expression<'a>,
) -> Option<(&'s CallExpression<'a>, &'static str)> {
    if !matches!(pattern, BindingPattern::ObjectPattern(_)) {
        return None;
    }
    let call = unwrap_call_expression(init)?;
    let name = vize_ir_l2::framework::vue::direct_callee(call)?;
    let replacement = match name.name.as_str() {
        "defineProps" if !REACTIVE => "__props",
        "withDefaults" => "__props",
        "defineSlots" => "_useSlots()",
        _ => return None,
    };
    Some((call, replacement))
}

pub(super) fn declaration<const REACTIVE: bool>(
    statement: &Statement<'_>,
    content: &str,
    runtime_bindings: &FxHashSet<String>,
    preserve_runtime_erased_macros: bool,
) -> Option<(String, Runs)> {
    let Statement::VariableDeclaration(declaration) = statement else {
        return None;
    };
    if !declaration.declarations.iter().any(|declarator| {
        declarator
            .init
            .as_ref()
            .and_then(|init| retained_call::<REACTIVE>(&declarator.id, init))
            .is_some()
    }) {
        return None;
    }
    let mut text = String::default();
    let mut runs = Runs::default();
    let first = declaration.declarations.first()?;
    copy(
        &mut text,
        &mut runs,
        content,
        declaration.span.start as usize,
        first.span.start as usize,
    )?;
    let mut retained = false;
    for declarator in &declaration.declarations {
        let props = declarator
            .init
            .as_ref()
            .and_then(|init| retained_call::<REACTIVE>(&declarator.id, init));
        // The setup assembler emits simple macro bindings and model tuples.
        // Props and object-shaped slots keep their original binding patterns.
        if props.is_none()
            && declarator
                .init
                .as_ref()
                .and_then(unwrap_call_expression)
                .is_some_and(|call| {
                    is_macro_call(call, runtime_bindings, preserve_runtime_erased_macros)
                })
        {
            continue;
        }
        if retained {
            text.push_str(", ");
        }
        retained = true;
        let start = declarator.span.start as usize;
        let end = declarator.span.end as usize;
        if let Some((call, replacement)) = props {
            copy(
                &mut text,
                &mut runs,
                content,
                start,
                call.span.start as usize,
            )?;
            runs.point(text.len(), call.span.start as usize);
            text.push_str(replacement);
            copy(&mut text, &mut runs, content, call.span.end as usize, end)?;
        } else {
            copy(&mut text, &mut runs, content, start, end)?;
        }
    }
    text.push(';');
    Some((text, runs))
}

fn copy(text: &mut String, runs: &mut Runs, content: &str, start: usize, end: usize) -> Option<()> {
    let copied = content.get(start..end)?;
    runs.copy(text.len(), start, copied.len());
    text.push_str(copied);
    Some(())
}
