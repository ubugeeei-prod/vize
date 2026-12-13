//! Charge text before allocation, including intermediate environment copies.
use oxc_allocator::Allocator;
use oxc_ast::ast::Statement;
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_carton::{CompactString, cstr};

use super::{Environment, Expansion};

impl Expansion<'_> {
    pub(super) fn charge(&mut self, bytes: usize) -> Option<()> {
        let Some(left) = self.remaining_bytes.checked_sub(bytes) else {
            self.exhausted = true;
            return None;
        };
        self.remaining_bytes = left;
        Some(())
    }

    pub(super) fn source(
        &mut self,
        prefix: &str,
        value: &str,
        suffix: &str,
    ) -> Option<CompactString> {
        self.charge(
            prefix
                .len()
                .checked_add(value.len())?
                .checked_add(suffix.len())?,
        )?;
        Some(cstr!("{prefix}{value}{suffix}"))
    }

    pub(super) fn wrap(&mut self, value: &str) -> Option<CompactString> {
        self.source("(", value, ")")
    }

    pub(super) fn clone_environment(&mut self, environment: &Environment) -> Option<Environment> {
        let bytes = environment
            .iter()
            .try_fold(0usize, |bytes, (name, value)| {
                bytes
                    .checked_add(name.len())?
                    .checked_add(value.as_ref().map_or(0, |value| value.len()))
            })?;
        self.charge(bytes)?;
        Some(environment.clone())
    }

    pub(super) fn root_environment(&mut self, declaration: &str) -> Option<Environment> {
        let source = self.source("type __Params<", declaration, "> = never")?;
        let allocator = Allocator::default();
        let parsed = Parser::new(&allocator, &source, SourceType::ts()).parse();
        if parsed.panicked || !parsed.diagnostics.is_empty() {
            return None;
        }
        let Statement::TSTypeAliasDeclaration(alias) = parsed.program.body.first()? else {
            return None;
        };
        let parameters = &alias.type_parameters.as_ref()?.params;
        if parameters.len() > 64 {
            return None;
        }
        let mut result = Environment::default();
        for parameter in parameters {
            let name = parameter.name.name.as_str();
            self.charge(name.len().checked_mul(2)?)?;
            result.insert(CompactString::new(name), Some(CompactString::new(name)));
        }
        Some(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vize_carton::FxHashSet;

    #[test]
    fn environment_copies_reserve_all_value_bytes_before_cloning() {
        let world = super::super::ResolvedTypeWorld::default();
        let environment = Environment::from_iter([("T".into(), Some("0123456789".into()))]);
        let mut expansion = Expansion {
            world: &world,
            visiting: FxHashSet::default(),
            remaining: 1024,
            remaining_bytes: 10,
            needs_modules: false,
            static_fallbacks: Vec::new(),
            exhausted: false,
            in_payload: false,
        };
        assert_eq!(expansion.clone_environment(&environment), None);
        assert_eq!(expansion.remaining_bytes, 10);
        expansion.remaining_bytes = 11;
        assert_eq!(expansion.clone_environment(&environment), Some(environment));
        assert_eq!(expansion.remaining_bytes, 0);
    }

    #[test]
    fn wrapping_reserves_the_complete_output_before_formatting() {
        let world = super::super::ResolvedTypeWorld::default();
        let mut expansion = Expansion {
            world: &world,
            visiting: FxHashSet::default(),
            remaining: 1024,
            remaining_bytes: 6,
            needs_modules: false,
            static_fallbacks: Vec::new(),
            exhausted: false,
            in_payload: false,
        };
        assert_eq!(expansion.wrap("value"), None);
        assert_eq!(expansion.remaining_bytes, 6);
        expansion.remaining_bytes = 7;
        assert_eq!(expansion.wrap("value"), Some("(value)".into()));
        assert_eq!(expansion.remaining_bytes, 0);
    }
}
