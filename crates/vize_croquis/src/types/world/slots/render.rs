//! Render supported types with declaration-scoped alias substitution. Source
//! fragments outside substituted child types remain byte-for-byte authored.
use oxc_allocator::Allocator;
use oxc_ast::ast::{Statement, TSSignature, TSType, TSTypeOperatorOperator};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType, Span};
use vize_carton::{CompactString, cstr};

use super::{Environment, Expansion, TypeDeclarationKind, text};

fn package_name(specifier: &str) -> bool {
    fn valid(part: &str) -> bool {
        !part.is_empty()
            && !part.starts_with('.')
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
    }
    if let Some(scoped) = specifier.strip_prefix('@') {
        scoped
            .split_once('/')
            .is_some_and(|(scope, name)| valid(scope) && valid(name))
    } else {
        valid(specifier)
    }
}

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
                // Qualified imports preserve the declaration's exported name even
                // when an imported slot map used a local alias. Relative modules
                // cannot be moved to the SFC's scope this way.
                if self.in_payload
                    && let Some(import) = self.world.modules.get(module)?.imports.get(name)
                    && let Some(export) = import.exported.as_deref()
                    && package_name(&import.target.specifier)
                    // A bare import in the generated SFC must resolve from the same
                    // scope. Otherwise expand the alias in its declaring module.
                    && (module == self.world.root_module.as_str()
                        || (import.target.module.is_some()
                            && self.world.modules.get(&self.world.root_module)?.imports.values()
                                .any(|local| local.target == import.target)))
                    && export
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'$'))
                    && export.bytes().next().is_some_and(|b| !b.is_ascii_digit())
                {
                    let specifier = &import.target.specifier;
                    self.charge(specifier.len().checked_add(export.len())?.checked_add(11)?)?;
                    let mut replacements = vec![(
                        reference.type_name.span(),
                        cstr!("import('{specifier}').{export}"),
                    )];
                    if let Some(args) = &reference.type_arguments {
                        for arg in &args.params {
                            replacements.push((arg.span(), self.render(module, source, arg, env)?));
                        }
                    }
                    return self.splice(source, ty.span(), &replacements);
                }
                let id = self.lookup(module, name)?;
                let world = self.world;
                let declaration = world.declaration(&id)?;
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
            static_fallbacks: Vec::new(),
            exhausted: false,
            in_payload: false,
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
