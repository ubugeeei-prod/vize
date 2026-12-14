//! Render supported types with declaration-scoped alias substitution. Source
//! fragments outside substituted child types remain byte-for-byte authored.
mod opaque;

use oxc_allocator::Allocator;
use oxc_ast::ast::{Statement, TSSignature, TSType, TSTypeOperatorOperator};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType, Span};
use vize_carton::CompactString;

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
                if let Some(value) = env.get(name) {
                    if reference.type_arguments.is_some() {
                        return None;
                    }
                    let value = value.as_ref()?;
                    self.charge(value.len())?;
                    return Some(value.clone());
                }
                if self.is_forwarded_vue_ref(module, name) {
                    // The barrel is intentionally not followed, but nested
                    // opaque payloads still obey the same visiting/depth guard.
                    let id = super::TypeDeclarationId {
                        module: module.into(),
                        name: name.into(),
                    };
                    if !self.visiting.insert(id.clone()) {
                        return None;
                    }
                    let payload = self.opaque_package_reference(module, source, reference, env);
                    self.visiting.remove(&id);
                    return self.wrap(&payload?);
                }
                let id = self.lookup(module, name)?;
                let world = self.world;
                let declaration = world.declaration(&id)?;
                if !self.visiting.insert(id.clone()) {
                    return None;
                }
                let result = (|| {
                    if declaration.kind == TypeDeclarationKind::Interface {
                        return self.opaque_package_reference(module, source, reference, env);
                    }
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
                return self.wrap(&result?);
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
            // Parenthesize replacements so an alias union cannot change the
            // precedence of an indexed access, intersection or array type.
            replacements.push((child.span(), self.wrap(&rendered)?));
        }
        self.splice(source, ty.span(), &replacements)
    }

    fn render_expression(
        &mut self,
        module: &str,
        expression: &str,
        env: &Environment,
    ) -> Option<CompactString> {
        let source = self.source("type __SlotType = ", expression, "")?;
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
    fn splice(
        &mut self,
        source: &str,
        span: Span,
        replacements: &[(Span, CompactString)],
    ) -> Option<CompactString> {
        let mut result = CompactString::default();
        let mut cursor = span.start as usize;
        for (child, value) in replacements {
            let start = child.start as usize;
            let end = child.end as usize;
            if start < cursor || end < start || end > span.end as usize {
                return None;
            }
            let prefix = source.get(cursor..start)?;
            self.charge(prefix.len())?;
            result.push_str(prefix);
            self.charge(value.len())?;
            result.push_str(value);
            cursor = end;
        }
        let tail = source.get(cursor..span.end as usize)?;
        self.charge(tail.len())?;
        result.push_str(tail);
        Some(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vize_carton::FxHashSet;

    #[test]
    fn substitutions_and_appends_refuse_copies_larger_than_the_remaining_budget() {
        let world = super::super::ResolvedTypeWorld::default();
        let mut expansion = Expansion {
            world: &world,
            visiting: FxHashSet::default(),
            remaining: 1024,
            remaining_bytes: 9,
            needs_modules: false,
            parameter_counts: Vec::new(),
        };
        let environment = Environment::from_iter([("T".into(), Some("0123456789".into()))]);
        let source = "type Probe = T";
        let allocator = Allocator::default();
        let parsed = Parser::new(&allocator, source, SourceType::ts()).parse();
        let Some(Statement::TSTypeAliasDeclaration(alias)) = parsed.program.body.first() else {
            panic!("valid source");
        };
        assert_eq!(
            expansion.render("root", source, &alias.type_annotation, &environment),
            None
        );
        assert_eq!(expansion.remaining_bytes, 9);
        assert_eq!(
            expansion.splice(
                "T",
                Span::new(0, 1),
                &[(Span::new(0, 1), "0123456789".into())]
            ),
            None
        );
        assert_eq!(expansion.remaining_bytes, 9);
    }
}
