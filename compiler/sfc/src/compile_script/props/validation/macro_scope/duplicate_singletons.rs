//! Preserve singleton macro contracts before codegen consumes the one-call
//! fields of ScriptSetupMacros. defineModel deliberately remains repeatable.

use oxc_ast::ast::{CallExpression, Expression, Program, Statement};

use super::super::block_location_for_span;
use crate::types::SfcError;

struct SingletonMacro {
    name: &'static str,
    bit: u8,
    assigned: bool,
    code: &'static str,
    message: &'static str,
}

static MACROS: [SingletonMacro; 5] = [
    SingletonMacro {
        name: "defineProps",
        bit: 1,
        assigned: true,
        code: "SCRIPT_SETUP_DUPLICATE_DEFINE_PROPS",
        message: "duplicate defineProps() call",
    },
    SingletonMacro {
        name: "defineEmits",
        bit: 2,
        assigned: true,
        code: "SCRIPT_SETUP_DUPLICATE_DEFINE_EMITS",
        message: "duplicate defineEmits() call",
    },
    SingletonMacro {
        name: "defineOptions",
        bit: 4,
        assigned: false,
        code: "SCRIPT_SETUP_DUPLICATE_DEFINE_OPTIONS",
        message: "duplicate defineOptions() call",
    },
    SingletonMacro {
        name: "defineSlots",
        bit: 8,
        assigned: true,
        code: "SCRIPT_SETUP_DUPLICATE_DEFINE_SLOTS",
        message: "duplicate defineSlots() call",
    },
    SingletonMacro {
        name: "defineExpose",
        bit: 16,
        assigned: false,
        code: "SCRIPT_SETUP_DUPLICATE_DEFINE_EXPOSE",
        message: "duplicate defineExpose() call",
    },
];

/// Only possible duplicates need another AST walk. Unicode escapes can spell
/// a macro identifier without its literal name occurring in the source.
pub(super) fn possible_duplicate(source: &str) -> bool {
    if source.contains("\\u") {
        return true;
    }
    let mut seen = 0;
    for (start, _) in source.match_indices("define") {
        let Some(tail) = source.get(start..) else {
            continue;
        };
        let Some(candidate) = MACROS
            .iter()
            .find(|candidate| tail.starts_with(candidate.name))
        else {
            continue;
        };
        if seen & candidate.bit != 0 {
            return true;
        }
        seen |= candidate.bit;
    }
    false
}

pub(super) fn validate(
    program: &Program<'_>,
    block_start: usize,
    sfc_source: &str,
) -> Result<(), SfcError> {
    let mut seen = 0;
    for statement in &program.body {
        match statement {
            Statement::ExpressionStatement(statement) => {
                check(
                    &statement.expression,
                    false,
                    &mut seen,
                    block_start,
                    sfc_source,
                )?;
            }
            Statement::VariableDeclaration(declaration) => {
                for declarator in &declaration.declarations {
                    if let Some(init) = &declarator.init {
                        check(init, true, &mut seen, block_start, sfc_source)?;
                    }
                }
            }
            _ => {}
        }
    }
    Ok(())
}

fn macro_call<'a, 'b>(
    mut expression: &'b Expression<'a>,
) -> Option<(&'static SingletonMacro, &'b CallExpression<'a>)> {
    let mut defaults_wrapper = false;
    loop {
        let Expression::CallExpression(call) = expression.get_inner_expression() else {
            return None;
        };
        if call.optional {
            return None;
        }
        let mut callee = &call.callee;
        while let Expression::ParenthesizedExpression(paren) = callee {
            callee = &paren.expression;
        }
        let Expression::Identifier(callee) = callee else {
            return None;
        };
        if let Some(candidate) = MACROS
            .iter()
            .find(|candidate| callee.name == candidate.name)
        {
            return (!defaults_wrapper || candidate.name == "defineProps")
                .then_some((candidate, call));
        }
        if callee.name != "withDefaults" {
            return None;
        }
        defaults_wrapper = true;
        expression = call.arguments.first()?.as_expression()?;
    }
}

fn check(
    expression: &Expression<'_>,
    assigned: bool,
    seen: &mut u8,
    block_start: usize,
    sfc_source: &str,
) -> Result<(), SfcError> {
    let Some((candidate, call)) = macro_call(expression) else {
        return Ok(());
    };
    if assigned && !candidate.assigned {
        // defineExpose in an initializer is an ordinary runtime call. An
        // assigned defineOptions is a separate invalid-use diagnostic, not a
        // second supported macro statement.
        return Ok(());
    }
    if *seen & candidate.bit == 0 {
        // Vue permits no-argument defineOptions calls before the first
        // actual options object. Once consumed, even an empty call duplicates it.
        if candidate.name != "defineOptions" || !call.arguments.is_empty() {
            *seen |= candidate.bit;
        }
        return Ok(());
    }
    Err(SfcError {
        message: candidate.message.into(),
        code: Some(candidate.code.into()),
        loc: Some(block_location_for_span(
            sfc_source,
            block_start + call.span.start as usize,
            block_start + call.span.end as usize,
        )),
    })
}

#[cfg(test)]
mod tests {
    use super::possible_duplicate;

    #[test]
    fn distinct_singletons_do_not_request_an_extra_ast_walk() {
        assert!(!possible_duplicate(
            "const props = defineProps(['value']); const emit = defineEmits(['change']);"
        ));
        assert!(!possible_duplicate(
            "defineProps(); defineEmits(); defineOptions({}); defineSlots(); defineExpose(); defineModel('a'); defineModel('b');"
        ));
        assert!(possible_duplicate(
            "defineEmits(['a']); defineEmits(['b']);"
        ));
        assert!(possible_duplicate(
            "/* 日本語 */ defineSlots(); /* é */ defineSlots();"
        ));
        assert!(possible_duplicate(r"defineSlots(); d\u0065fineSlots();"));
    }
}
