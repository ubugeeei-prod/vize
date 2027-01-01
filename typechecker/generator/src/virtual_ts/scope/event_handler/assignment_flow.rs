//! Keep an illegal const write visible while recovering the assigned union
//! member for subsequent reads in the same straight-line event handler.
use crate::virtual_ts::{
    TextBuf, VizeSemanticLink, VizeSemanticLinkKind,
    template_binding_access::TemplateBindingAccess, types::VizeSubSpan,
};
use oxc_allocator::Allocator;
use oxc_ast::ast::{AssignmentTarget, Expression, Statement};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType};
use std::ops::Range;
use vize_carton::append;

pub(super) struct Plan<'a> {
    name: &'a str,
    target: Range<usize>,
    before: &'a str,
    value: &'a str,
    reads: &'a str,
}

// Only direct member reads and calls without arguments can use this recovery.
// In particular, a second assignment, a branch or a closure stays lexical.
fn reads_member(expr: &Expression<'_>, name: &str) -> bool {
    let mut current = match expr {
        Expression::CallExpression(call) if call.arguments.is_empty() => &call.callee,
        other => other,
    };
    if !matches!(current, Expression::StaticMemberExpression(_)) {
        return false;
    }
    while let Expression::StaticMemberExpression(member) = current {
        current = &member.object;
    }
    matches!(current, Expression::Identifier(id) if id.name == name)
}

pub(super) fn plan<'a>(source: &'a str, access: &TemplateBindingAccess<'_>) -> Option<Plan<'a>> {
    if access.written_plain_unions.is_empty()
        || !access.is_top_level_handler()
        || source.contains("__vize_assigned")
        || source.contains("\\u")
        || source.contains("eval")
    {
        return None;
    }
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, source, SourceType::ts()).parse();
    if parsed.panicked || !parsed.diagnostics.is_empty() || !parsed.program.directives.is_empty() {
        return None;
    }
    let (Statement::ExpressionStatement(first), rest) = parsed.program.body.split_first()? else {
        return None;
    };
    let Expression::AssignmentExpression(assignment) = &first.expression else {
        return None;
    };
    let AssignmentTarget::AssignmentTargetIdentifier(target) = &assignment.left else {
        return None;
    };
    let name = source.get(target.span.start as usize..target.span.end as usize)?;
    if !assignment.operator.is_assign()
        || !matches!(assignment.right, Expression::ObjectExpression(_))
        || !access.written_plain_unions.iter().any(|id| id.as_str() == name)
        || rest.is_empty()
        || !rest.iter().all(|statement| {
            matches!(statement, Statement::ExpressionStatement(expr) if reads_member(&expr.expression, name))
        })
    {
        return None;
    }
    let (head, reads) = source.split_at_checked(first.span.end as usize)?;
    let (before, value) = head.split_at_checked(assignment.right.span().start as usize)?;
    Some(Plan {
        name,
        target: target.span.start as usize..target.span.end as usize,
        before,
        value,
        reads,
    })
}

impl Plan<'_> {
    pub(super) fn emit(
        &self,
        ts: &mut TextBuf,
        start: usize,
        indent: &str,
        links: &mut Vec<VizeSemanticLink>,
    ) -> (Range<usize>, Vec<VizeSubSpan>) {
        // A failed assignment to a const never narrows it in TypeScript. The
        // inner assignment gives the RHS the declared type and evaluates it
        // once. The outer assignment still checks the original const. Only
        // the block containing the remaining reads sees the narrowed value.
        let name = self.name;
        append!(*ts, "{indent}let __vize_assigned: typeof {name};\n{indent}");
        let begin = ts.len();
        let mut spans = Vec::with_capacity(4);
        let mut offset = start;
        let mut copy = |ts: &mut TextBuf, text: &str| {
            let at = ts.len();
            ts.push_str(text);
            spans.push(VizeSubSpan {
                gen_range: at..ts.len(),
                src_range: offset..offset + text.len(),
            });
            offset += text.len();
        };
        copy(ts, self.before);
        // Keep the synthetic target off both inclusive mapping boundaries.
        // A missing required property is diagnosed on this inner assignment.
        append!(*ts, "\n{indent}  ");
        let alias = ts.len();
        ts.push_str("__vize_assigned");
        let target = VizeSubSpan {
            gen_range: alias..ts.len(),
            src_range: start + self.target.start..start + self.target.end,
        };
        ts.push_str(" = ");
        copy(ts, self.value);
        append!(*ts, "\n{indent}{{ const ");
        // The assignment target still resolves to the setup symbol. Link that
        // use to the block-local declaration so editor queries cross the shadow.
        let shadow = ts.len();
        ts.push_str(name);
        links.push(VizeSemanticLink {
            source_range: begin + self.target.start..begin + self.target.end,
            target_range: shadow..ts.len(),
            kind: VizeSemanticLinkKind::VueSetupTemplateRefUnwrap,
        });
        ts.push_str(" = __vize_assigned;");
        copy(ts, self.reads);
        spans.insert(1, target);
        let end = ts.len();
        append!(*ts, "\n{indent}}}  // handler expression\n");
        (begin..end, spans)
    }
}
