//! Conservative, lexical expansion of disjoint slot-name call signatures.
//! Unsupported contracts retain the ordinary TypeScript slot-map path in full.

mod budget;
mod domains;
mod members;
mod render;
#[cfg(test)]
mod tests;

use oxc_allocator::Allocator;
use oxc_ast::ast::{Statement, TSType, TSTypeParameterInstantiation};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType, Span};
use vize_carton::{CompactString, FxHashMap, FxHashSet};

use super::{
    ResolvedTypeWorld, TypeDeclarationId, TypeDeclarationKind, TypeLookup, UnknownTypeReason,
};

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ScopedSlotSignatures {
    pub signatures: Vec<ScopedSlotSignature>,
    pub complete: bool,
    pub has_pattern_keys: bool,
    /// Only a missing imported module requests expansion of the source graph.
    pub needs_modules: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScopedSlotSignature {
    pub key_type: CompactString,
    pub payload_type: CompactString,
    /// Authored methods retain bivariant annotation checks.
    pub method: bool,
}

type Environment = FxHashMap<CompactString, Option<CompactString>>;

struct Expansion<'a> {
    world: &'a ResolvedTypeWorld,
    visiting: FxHashSet<TypeDeclarationId>,
    remaining: usize,
    remaining_bytes: usize,
    needs_modules: bool,
    in_payload: bool,
    parameter_counts: Vec<usize>,
}

impl ResolvedTypeWorld {
    /// Recover callbacks only when every slot has a provably disjoint string
    /// domain. Never choose an overload ordering for overlapping intersections.
    pub fn resolve_slot_signatures(
        &self,
        expression: &str,
        generic_declaration: &str,
    ) -> ScopedSlotSignatures {
        self.resolve_slot_signatures_with_parameter_counts(expression, generic_declaration)
            .0
    }

    /// Resolve the same disjoint contracts and retain each callback's arity.
    /// Counts follow the signature order; incomplete contracts return no rows.
    pub fn resolve_slot_signatures_with_parameter_counts(
        &self,
        expression: &str,
        generic_declaration: &str,
    ) -> (ScopedSlotSignatures, Vec<usize>) {
        let mut expansion = Expansion {
            world: self,
            visiting: FxHashSet::default(),
            remaining: 1024,
            remaining_bytes: 64 * 1024,
            needs_modules: false,
            in_payload: false,
            parameter_counts: Vec::new(),
        };
        let Some(environment) = expansion.root_environment(generic_declaration) else {
            return (ScopedSlotSignatures::default(), Vec::new());
        };
        let signatures = expansion.contract(&self.root_module, expression, &environment);
        let patterns = signatures
            .as_ref()
            .filter(|s| !s.is_empty())
            .and_then(|s| domains::disjoint(s));
        let complete = patterns.is_some()
            && signatures
                .as_ref()
                .is_some_and(|rows| rows.len() == expansion.parameter_counts.len());
        let parameter_counts = if complete {
            expansion.parameter_counts
        } else {
            Vec::new()
        };
        let resolved = ScopedSlotSignatures {
            signatures: if complete {
                signatures.unwrap_or_default()
            } else {
                Vec::new()
            },
            complete,
            has_pattern_keys: patterns.unwrap_or(false),
            needs_modules: expansion.needs_modules,
        };
        (resolved, parameter_counts)
    }
}

impl Expansion<'_> {
    fn step(&mut self) -> Option<()> {
        self.remaining = self.remaining.checked_sub(1)?;
        (self.visiting.len() < 64).then_some(())
    }

    fn contract(
        &mut self,
        module: &str,
        expression: &str,
        env: &Environment,
    ) -> Option<Vec<ScopedSlotSignature>> {
        self.step()?;
        let source = self.source("type __SlotContract = ", expression, "")?;
        let allocator = Allocator::default();
        let parsed = Parser::new(&allocator, &source, SourceType::ts()).parse();
        if parsed.panicked || !parsed.diagnostics.is_empty() {
            return None;
        }
        let Statement::TSTypeAliasDeclaration(alias) = parsed.program.body.first()? else {
            return None;
        };
        self.contract_ast(module, &source, &alias.type_annotation, env)
    }

    fn contract_ast(
        &mut self,
        module: &str,
        source: &str,
        ty: &TSType<'_>,
        env: &Environment,
    ) -> Option<Vec<ScopedSlotSignature>> {
        self.step()?;
        match ty {
            TSType::TSParenthesizedType(inner) => {
                self.contract_ast(module, source, &inner.type_annotation, env)
            }
            TSType::TSIntersectionType(intersection) => {
                let mut result = Vec::new();
                for part in &intersection.types {
                    result.extend(self.contract_ast(module, source, part, env)?);
                }
                Some(result)
            }
            TSType::TSTypeReference(reference) => {
                let name = text(source, reference.type_name.span())?;
                if env.contains_key(name) {
                    return None;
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
                    self.contract(&id.module, &declaration.body, &bound)
                })();
                self.visiting.remove(&id);
                result
            }
            TSType::TSTypeLiteral(literal) => self.members(module, source, &literal.members, env),
            TSType::TSMappedType(mapped) => self.mapped(module, source, mapped, env),
            _ => None,
        }
    }

    fn lookup(&mut self, module: &str, name: &str) -> Option<TypeDeclarationId> {
        match self.world.resolve(module, name) {
            TypeLookup::Found(id) => Some(id),
            TypeLookup::Unknown(reference) => {
                self.needs_modules |= reference.reason == UnknownTypeReason::MissingModule;
                None
            }
        }
    }

    fn arguments(
        &mut self,
        module: &str,
        source: &str,
        args: Option<&TSTypeParameterInstantiation<'_>>,
        parameters: Option<&str>,
        env: &Environment,
    ) -> Option<Environment> {
        let source_params =
            self.source("type __Params", parameters.unwrap_or_default(), " = never")?;
        let allocator = Allocator::default();
        let parsed = Parser::new(&allocator, &source_params, SourceType::ts()).parse();
        if parsed.panicked || !parsed.diagnostics.is_empty() {
            return None;
        }
        let Statement::TSTypeAliasDeclaration(alias) = parsed.program.body.first()? else {
            return None;
        };
        let parameter_count = alias.type_parameters.as_ref().map_or(0, |p| p.params.len());
        if parameter_count != args.map_or(0, |a| a.params.len()) {
            return None;
        }
        let mut result = Environment::default();
        if let (Some(parameters), Some(args)) = (&alias.type_parameters, args) {
            for (parameter, argument) in parameters.params.iter().zip(&args.params) {
                if parameter.r#in || parameter.out || parameter.r#const {
                    return None;
                }
                let value = self.render(module, source, argument, env)?;
                self.charge(parameter.name.name.len())?;
                result.insert(
                    CompactString::new(parameter.name.name.as_str()),
                    Some(value),
                );
            }
        }
        Some(result)
    }
}

fn text(source: &str, span: Span) -> Option<&str> {
    source.get(span.start as usize..span.end as usize)
}
