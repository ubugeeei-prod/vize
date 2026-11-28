//! Original L2 import selections reused by the complete Canon projection.
use super::{IdentifierUsage, ImportNames, TypeOnlyImportPlan, ValueImportNames};
use oxc_span::SourceType;
use vize_carton::{CompactString, FxHashSet, String};
use vize_croquis::Croquis;
use vize_l0::Span;
use vize_l1::embed::authored_program::AuthoredProgram;
use vize_l2::query::script::{
    DeclarationSyntaxError, ScriptDeclarationKind, ScriptDeclarations, ScriptImportStatement,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OriginalImportError {
    Grammar,
    Syntax(DeclarationSyntaxError),
    Source,
    StatementSelection,
}

/// Original import declarations with raw local spellings and syntactic type
/// status. Construction borrows the genuine original L1 Program through L2's
/// shared declaration query. These facts grant no resolved File admission.
pub struct OriginalImportFacts<'a> {
    query: ScriptDeclarations<'a, 'a>,
}

impl core::fmt::Debug for OriginalImportFacts<'_> {
    fn fmt(&self, formatter: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        formatter
            .debug_struct("OriginalImportFacts")
            .field("block", &self.query.block())
            .finish_non_exhaustive()
    }
}

impl<'a> OriginalImportFacts<'a> {
    #[inline]
    pub fn new(original: &'a AuthoredProgram<'a>) -> Result<Self, OriginalImportError> {
        // Every compatibility import slice is parsed with this exact grammar.
        if original.source_type() != SourceType::ts() {
            return Err(OriginalImportError::Grammar);
        }
        let query = ScriptDeclarations::new(original).map_err(OriginalImportError::Syntax)?;
        let block = query.block();
        let mut failed = false;
        query.visit_import_statements(|statement| {
            statement.visit_names(|local| {
                let ScriptDeclarationKind::Import { .. } = local.kind else {
                    failed = true;
                    return;
                };
                if block
                    .root_source()
                    .get(local.span.start as usize..local.span.end as usize)
                    .is_none()
                {
                    failed = true;
                }
            });
        });
        if failed {
            return Err(OriginalImportError::Source);
        }
        Ok(Self { query })
    }

    #[inline]
    pub(in crate::virtual_ts::generator) fn whitespace_source(&self) -> Option<&'a str> {
        self.query.whitespace_source().map(|block| block.source())
    }

    #[inline]
    pub(in crate::virtual_ts::generator) fn validate(
        &self,
        summary: &Croquis,
        script: Option<&str>,
    ) -> Result<(), OriginalImportError> {
        if !script.is_some_and(|script| core::ptr::eq(script, self.query.block().source())) {
            return Err(OriginalImportError::Source);
        }
        if summary
            .import_statements
            .iter()
            .any(|import| self.statement((import.start, import.end)).is_none())
        {
            return Err(OriginalImportError::StatementSelection);
        }
        Ok(())
    }

    fn statement(&self, span: (u32, u32)) -> Option<ScriptImportStatement<'a, 'a>> {
        let start = self.query.block().start();
        self.query.import_statement_at(Span::new(
            start.checked_add(span.0)?,
            start.checked_add(span.1)?,
        ))
    }

    fn names<'f>(
        &'f self,
        summary: &'f Croquis,
        type_only: bool,
    ) -> impl Iterator<Item = &'a str> + 'f {
        let root = self.query.block().root_source();
        summary
            .import_statements
            .iter()
            .filter_map(|import| self.statement((import.start, import.end)))
            .flat_map(ScriptImportStatement::names)
            .filter_map(move |local| match local.kind {
                ScriptDeclarationKind::Import { type_only: actual } if actual == type_only => {
                    root.get(local.span.start as usize..local.span.end as usize)
                }
                _ => None,
            })
    }

    pub(super) fn value_names<'f>(
        &'f self,
        summary: &'f Croquis,
    ) -> impl Iterator<Item = &'a str> + 'f {
        self.names(summary, false)
    }

    pub(in crate::virtual_ts::generator) fn type_names<'f>(
        &'f self,
        summary: &'f Croquis,
    ) -> impl Iterator<Item = &'a str> + 'f {
        self.names(summary, true)
    }
}

impl<'a> ImportNames<'a> {
    pub(in crate::virtual_ts::generator) fn from_original(
        summary: &Croquis,
        script_content: &'a str,
        usage: &IdentifierUsage,
        original: &'a OriginalImportFacts<'a>,
    ) -> Self {
        let mut names = original.value_names(summary).peekable();
        let bindings = if names.peek().is_none() {
            FxHashSet::default()
        } else {
            crate::virtual_ts::script_facts::with_bindings(summary, |bindings| {
                names
                    .filter(|name| bindings.contains_binding(name))
                    .map(CompactString::new)
                    .collect::<FxHashSet<_>>()
            })
        };
        let without_script_value_use = bindings
            .iter()
            .filter(|name| !usage.value_refs.contains(*name))
            .map(|name| String::from(name.as_str()))
            .collect();
        Self {
            values: ValueImportNames {
                bindings,
                without_script_value_use,
            },
            type_only: TypeOnlyImportPlan {
                script_content: Some(script_content),
                prepared: summary.macros.define_props().is_some().then(|| {
                    original
                        .type_names(summary)
                        .map(CompactString::new)
                        .collect()
                }),
                original: Some(original),
            },
        }
    }
}

#[cfg(test)]
mod tests;
