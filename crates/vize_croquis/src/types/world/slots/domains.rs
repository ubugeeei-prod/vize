use oxc_allocator::Allocator;
use oxc_ast::ast::{Statement, TSLiteral, TSType};
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_carton::{CompactString, cstr};

use super::ScopedSlotSignature;

enum Domain {
    Literal(CompactString),
    Template(CompactString, CompactString),
}

pub(super) fn disjoint(
    signatures: &[ScopedSlotSignature],
    static_fallbacks: &[CompactString],
) -> Option<bool> {
    let domains: Option<Vec<_>> = signatures
        .iter()
        .map(|s| &s.key_type)
        .chain(static_fallbacks)
        .map(|key| domain(key))
        .collect();
    let domains = domains?;
    domains
        .iter()
        .enumerate()
        .all(|(index, left)| {
            domains
                .iter()
                .take(index)
                .all(|right| separate(left, right))
        })
        .then(|| {
            domains
                .iter()
                .any(|domain| matches!(domain, Domain::Template(..)))
        })
}

fn domain(expression: &str) -> Option<Domain> {
    let source = cstr!("type __Key = {expression}");
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, &source, SourceType::ts()).parse();
    if parsed.panicked || !parsed.diagnostics.is_empty() {
        return None;
    }
    let Statement::TSTypeAliasDeclaration(alias) = parsed.program.body.first()? else {
        return None;
    };
    domain_ast(&alias.type_annotation)
}

fn domain_ast(ty: &TSType<'_>) -> Option<Domain> {
    match ty {
        TSType::TSParenthesizedType(inner) => domain_ast(&inner.type_annotation),
        TSType::TSLiteralType(literal) => match &literal.literal {
            TSLiteral::StringLiteral(value) => {
                Some(Domain::Literal(CompactString::new(value.value.as_str())))
            }
            _ => None,
        },
        TSType::TSTemplateLiteralType(template)
            if template.types.len() == 1 && template.quasis.len() == 2 =>
        {
            Some(Domain::Template(
                CompactString::new(template.quasis.first()?.value.cooked.as_ref()?.as_str()),
                CompactString::new(template.quasis.get(1)?.value.cooked.as_ref()?.as_str()),
            ))
        }
        _ => None,
    }
}

fn separate(left: &Domain, right: &Domain) -> bool {
    match (left, right) {
        (Domain::Literal(left), Domain::Literal(right)) => left != right,
        (Domain::Literal(value), Domain::Template(prefix, suffix))
        | (Domain::Template(prefix, suffix), Domain::Literal(value)) => {
            !value.starts_with(prefix.as_str())
                || !value.ends_with(suffix.as_str())
                || value.len() < prefix.len() + suffix.len()
        }
        (Domain::Template(lp, ls), Domain::Template(rp, rs)) => {
            (!lp.starts_with(rp.as_str()) && !rp.starts_with(lp.as_str()))
                || (!ls.ends_with(rs.as_str()) && !rs.ends_with(ls.as_str()))
        }
    }
}
