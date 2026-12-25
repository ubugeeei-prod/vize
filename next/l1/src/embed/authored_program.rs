//! Original whole-script syntax for tools using the stock parser options.
use oxc_parser::{Parser, ParserReturn};
use oxc_span::SourceType;
use vize_shared_lib::{Allocator, SourceBlock};

pub mod declarations;
pub mod initializers;

/// A syntax reader may inspect a recovered tree and its complete diagnostics.
/// The parse profile and byte frame stay attached to the original parser result.
pub struct AuthoredProgram<'a> {
    block: SourceBlock<'a>,
    source_type: SourceType,
    parsed: ParserReturn<'a>,
}

/// A sealed read-only view of one complete stock Program owned by L1's scope.
/// The parser borrow cannot escape the higher-ranked observation callback.
pub struct AuthoredProgramView<'p, 'a> {
    block: SourceBlock<'a>,
    source_type: SourceType,
    parsed: &'p ParserReturn<'a>,
}

impl<'p, 'a> AuthoredProgramView<'p, 'a> {
    #[must_use]
    pub const fn block(&self) -> SourceBlock<'a> {
        self.block
    }

    #[must_use]
    pub const fn source_type(&self) -> SourceType {
        self.source_type
    }

    #[must_use]
    pub const fn parsed(&self) -> &'p ParserReturn<'a> {
        self.parsed
    }
}

impl<'a> AuthoredProgram<'a> {
    #[must_use]
    pub fn parse(arena: &'a Allocator, block: SourceBlock<'a>, source_type: SourceType) -> Self {
        let parsed = Parser::new(arena.as_oxc(), block.source(), source_type).parse();
        Self {
            block,
            source_type,
            parsed,
        }
    }

    /// Retain the same stock Program in an existing original OXC arena.
    /// This reader needs no L0 parked-value pool or second allocation handle.
    #[must_use]
    pub fn parse_oxc(
        arena: &'a oxc_allocator::Allocator,
        block: SourceBlock<'a>,
        source_type: SourceType,
    ) -> Self {
        let parsed = Parser::new(arena, block.source(), source_type).parse();
        Self {
            block,
            source_type,
            parsed,
        }
    }

    /// Observe a whole original Program without returning its ownership carrier.
    ///
    /// L1 owns the standalone ParserReturn until the complete reader finishes.
    /// The checked block and requested profile remain attached in a sealed view,
    /// while an unused view needs no materialized owner metadata beside the AST.
    #[inline]
    pub fn with_oxc<R>(
        arena: &'a oxc_allocator::Allocator,
        block: SourceBlock<'a>,
        source_type: SourceType,
        read: impl for<'p> FnOnce(AuthoredProgramView<'p, 'a>) -> R,
    ) -> R {
        let parsed = Parser::new(arena, block.source(), source_type).parse();
        read(AuthoredProgramView {
            block,
            source_type,
            parsed: &parsed,
        })
    }

    #[must_use]
    pub const fn block(&self) -> SourceBlock<'a> {
        self.block
    }

    /// The requested profile survives the parser's resolution of Unambiguous inputs.
    #[must_use]
    pub const fn source_type(&self) -> SourceType {
        self.source_type
    }

    #[must_use]
    pub const fn parsed(&self) -> &ParserReturn<'a> {
        &self.parsed
    }
}

/// Parse each requested stock grammar once for this block, in first-request order.
/// An absent profile needs no parse. The callback owns its original Program for
/// the duration of the group so a final tool can consume it after read-only passes.
/// A failed reader stops the schedule before any later grammar is parsed.
pub fn visit_authored_profiles<E>(
    block: SourceBlock<'_>,
    profiles: &[Option<SourceType>],
    mut read: impl for<'p> FnMut(AuthoredProgram<'p>) -> Result<(), E>,
) -> Result<(), E> {
    let mut arena = Allocator::default();
    let mut first = true;
    for (i, &profile) in profiles.iter().enumerate() {
        if let Some(grammar) = profile
            && profiles.iter().take(i).all(|previous| *previous != profile)
        {
            if !first {
                let used = arena.allocated_bytes();
                arena.reset();
                if arena.as_oxc().capacity() < used {
                    drop(arena);
                    arena = Allocator::with_capacity(used);
                }
            }
            first = false;
            read(AuthoredProgram::parse(&arena, block, grammar))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use vize_shared_lib::SourceRoot;

    #[test]
    fn one_original_per_requested_grammar_and_no_parse_after_refusal() {
        let source = "<script>const x: number = 1</script>";
        let root = SourceRoot::new(source).unwrap();
        let block = root.block(&source[8..27], 8).unwrap();
        let js = Some(SourceType::mjs());
        let ts = Some(SourceType::ts());
        let mut reads = alloc::vec::Vec::new();
        let result = visit_authored_profiles(
            block,
            &[None, js, js, ts, None, Some(SourceType::tsx())],
            |syntax| {
                assert!(core::ptr::eq(syntax.block().root_source(), source));
                assert!(core::ptr::eq(syntax.block().source(), block.source()));
                reads.push((syntax.source_type(), syntax.parsed().diagnostics.is_empty()));
                if Some(syntax.source_type()) == ts {
                    Err(7)
                } else {
                    Ok(())
                }
            },
        );
        assert_eq!(result, Err(7));
        assert_eq!(
            reads,
            [(SourceType::mjs(), false), (SourceType::ts(), true)]
        );
        visit_authored_profiles::<()>(block, &[None, None], |_| panic!("unexpected parse"))
            .unwrap();
    }
}
