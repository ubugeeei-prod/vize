//! Render supported types with declaration-scoped alias substitution. Source
//! fragments outside substituted child types remain byte-for-byte authored.
use oxc_allocator::Allocator;
use oxc_ast::ast::{Statement, TSSignature, TSType, TSTypeOperatorOperator};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType, Span};
use vize_carton::{CompactString, cstr};

use super::{Environment, Expansion, TypeDeclarationKind, text};

impl Expansion<'_> {
    pub(super) fn render(
        &mut self,
        module: &str,
        source: &str,
        ty: &TSType<'_>,
        env: &Environment,
    ) -> Option<CompactString> {
        self.step()?;
        let mut children: Vec<&TSType<'_>> = Vec::new();
        match ty {
            TSType::TSTypeReference(reference) => {
                let name = text(source, reference.type_name.span())?;
                if let Some(value) = env.get(&name) {
                    return if reference.type_arguments.is_none() {
                        let value = value.as_ref()?;
                        self.charge(value.len())?;
                        Some(value.clone())
                    } else {
                        None
                    };
                }
                let id = self.lookup(module, &name)?;
                let declaration = self.world.declaration(&id)?.clone();
                if declaration.kind != TypeDeclarationKind::Alias
                    || !self.visiting.insert(id.clone())
                {
                    return None;
                }
                let result = (|| {
                    let bound = self.arguments(
                        module,
                        source,
                        reference.type_arguments.as_deref(),
                        declaration.type_parameters.as_deref(),
                        env,
                    )?;
                    self.render_expression(&id.module, &declaration.body, &bound)
                })();
                self.visiting.remove(&id);
                let value = result?;
                self.charge(value.len() + 2)?;
                return Some(cstr!("({value})"));
            }
            TSType::TSParenthesizedType(inner) => children.push(&inner.type_annotation),
            TSType::TSIntersectionType(intersection) => children.extend(intersection.types.iter()),
            TSType::TSUnionType(union) => children.extend(union.types.iter()),
            TSType::TSArrayType(array) => children.push(&array.element_type),
            TSType::TSIndexedAccessType(indexed) => {
                children.push(&indexed.object_type);
                children.push(&indexed.index_type);
            }
            TSType::TSTypeOperatorType(operator)
                if operator.operator == TSTypeOperatorOperator::Keyof =>
            {
                children.push(&operator.type_annotation)
            }
            TSType::TSTemplateLiteralType(template) => children.extend(template.types.iter()),
            TSType::TSTypeLiteral(literal) => {
                for member in &literal.members {
                    let TSSignature::TSPropertySignature(property) = member else {
                        return None;
                    };
                    if property.computed {
                        return None;
                    }
                    children.push(&property.type_annotation.as_ref()?.type_annotation);
                }
            }
            TSType::TSAnyKeyword(_)
            | TSType::TSUnknownKeyword(_)
            | TSType::TSNeverKeyword(_)
            | TSType::TSStringKeyword(_)
            | TSType::TSNumberKeyword(_)
            | TSType::TSBooleanKeyword(_)
            | TSType::TSBigIntKeyword(_)
            | TSType::TSSymbolKeyword(_)
            | TSType::TSObjectKeyword(_)
            | TSType::TSNullKeyword(_)
            | TSType::TSUndefinedKeyword(_)
            | TSType::TSVoidKeyword(_)
            | TSType::TSLiteralType(_) => {}
            _ => return None,
        }
        let mut replacements = Vec::with_capacity(children.len());
        for child in children {
            let rendered = self.render(module, source, child, env)?;
            self.charge(rendered.len() + 2)?;
            // Parenthesize replacements so an alias union cannot change the
            // precedence of an indexed access, intersection or array type.
            replacements.push((child.span(), cstr!("({rendered})")));
        }
        let span = ty.span();
        let replaced: usize = replacements
            .iter()
            .map(|(child, value)| value.len().saturating_sub(width(*child)))
            .sum();
        self.charge(width(span).saturating_add(replaced))?;
        splice(source, span, &replacements)
    }

    fn render_expression(
        &mut self,
        module: &str,
        expression: &str,
        env: &Environment,
    ) -> Option<CompactString> {
        let source = cstr!("type __SlotType = {expression}");
        let allocator = Allocator::default();
        let parsed = Parser::new(&allocator, &source, SourceType::ts()).parse();
        if parsed.panicked || !parsed.diagnostics.is_empty() {
            return None;
        }
        let Statement::TSTypeAliasDeclaration(alias) = parsed.program.body.first()? else {
            return None;
        };
        self.render(module, &source, &alias.type_annotation, env)
    }
}

fn width(span: Span) -> usize {
    span.end.saturating_sub(span.start) as usize
}

fn splice(
    source: &str,
    span: Span,
    replacements: &[(Span, CompactString)],
) -> Option<CompactString> {
    let mut result = vize_carton::String::default();
    let mut cursor = span.start as usize;
    for (child, value) in replacements {
        let start = child.start as usize;
        let end = child.end as usize;
        if start < cursor || end > span.end as usize {
            return None;
        }
        result.push_str(source.get(cursor..start)?);
        result.push_str(value);
        cursor = end;
    }
    result.push_str(source.get(cursor..span.end as usize)?);
    Some(CompactString::new(result))
}
