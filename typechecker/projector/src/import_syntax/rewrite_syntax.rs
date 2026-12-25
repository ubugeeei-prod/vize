//! One module-rewrite parse, kept so later passes over the same bytes reuse
//! its literals and stars instead of parsing the projection again.
//!
//! `vize check` rewrites each registered source once while building it, then
//! reads the same text again for reachability and rewrites it again when the
//! graph is final. Every one of those passes only needs what the first parse
//! found: the module specifier literals and, for a clean parse, the bare
//! `export *` edges. Both are a pure function of the source bytes and the
//! `SourceType`, so a later pass that holds byte-identical text may use them.

use oxc_allocator::Allocator;
use oxc_ast_visit::Visit;
use oxc_span::SourceType;
use vize_carton::{FxHashSet, String, ToCompactString};

use super::collect::{
    ModuleSpecifierCollector, SpanOccurrence, collect_specifier_spans,
    deduplicate_specifier_occurrences,
};
use super::empty_vue_stars::EmptyVueStar;
use super::{ImportSourceMap, ModuleSpecifierSpan, ModuleSpecifierSpans, RewriteResult};

/// What a star-capturing virtual-project rewrite does with its parse.
pub enum RewriteSyntaxMode<'a> {
    /// Parse, and hand the syntax back for later passes over the same text.
    Retain,
    /// As `Retain`, with syntax the caller already has for the same bytes.
    Adopt(ModuleRewriteSyntax),
    /// Replay this parse when it read exactly the same bytes; otherwise (and
    /// for `None`) parse, and drop the syntax with the rewrite.
    Reuse(Option<&'a ModuleRewriteSyntax>),
}

/// A star-capturing rewrite and, when retained, the parse it made.
pub struct SyntaxRewrite {
    pub result: RewriteResult,
    pub stars: Vec<EmptyVueStar>,
    /// The parse, under [`RewriteSyntaxMode::Retain`].
    pub syntax: Option<ModuleRewriteSyntax>,
    /// Literals the rewrite replaced, under [`RewriteSyntaxMode::Retain`].
    pub replaced: ReplacedLiterals,
}

impl SyntaxRewrite {
    /// `source` itself: no literal could need a rewrite, so nothing parsed.
    pub fn unchanged(source: &str) -> Self {
        Self::without_syntax(
            RewriteResult {
                code: source.to_compact_string(),
                source_map: ImportSourceMap::empty(),
            },
            Vec::new(),
        )
    }

    /// `source` itself, with the parse a later pass over it replays. Like
    /// [`SyntaxRewrite::unchanged`], it reports no star to edit now.
    pub fn unchanged_with_syntax(
        source: &str,
        source_type: SourceType,
        adopted: Option<ModuleRewriteSyntax>,
    ) -> Self {
        if let Some(syntax) = adopted.filter(|it| it.reusable_for(source, source_type)) {
            return Self {
                syntax: Some(syntax),
                ..Self::unchanged(source)
            };
        }
        let parsed = parse_rewrite_syntax(source, source_type, true);
        Self {
            syntax: Some(ModuleRewriteSyntax::retain(
                source,
                source_type,
                parsed.occurrences,
                &parsed.stars,
                parsed.recovered,
            )),
            ..Self::unchanged(source)
        }
    }

    pub fn without_syntax(result: RewriteResult, stars: Vec<EmptyVueStar>) -> Self {
        Self {
            result,
            stars,
            syntax: None,
            replaced: ReplacedLiterals::default(),
        }
    }
}

/// Literals and stars of one rewrite parse, offsets into the parsed source.
pub struct ParsedRewriteSyntax {
    /// Every module specifier literal, in the order the rewrite visits it.
    pub occurrences: Vec<SpanOccurrence>,
    pub stars: Vec<EmptyVueStar>,
    /// The parse panicked: `occurrences` come from the line-prefix recovery
    /// of [`collect_specifier_spans`] and no star was captured.
    pub recovered: bool,
}

/// Parse `source` once for a module rewrite.
pub fn parse_rewrite_syntax(
    source: &str,
    source_type: SourceType,
    capture_stars: bool,
) -> ParsedRewriteSyntax {
    let allocator = Allocator::default();
    vize_carton::micro_count!("canon.import_rewriter.rewrite_parse.calls", 1);
    vize_carton::micro_count!(
        "canon.import_rewriter.rewrite_parse.source_bytes",
        source.len()
    );
    let result = vize_carton::micro_span!(
        "canon.import_rewriter.rewrite_parse",
        vize_semantic::script_parser::parse_program_for_analysis(&allocator, source, source_type)
    );

    if result.panicked {
        return ParsedRewriteSyntax {
            occurrences: collect_specifier_spans(source, source_type),
            stars: Vec::new(),
            recovered: true,
        };
    }

    let capture_stars = capture_stars && result.diagnostics.is_empty();
    let mut collector = if capture_stars {
        ModuleSpecifierCollector::with_stars()
    } else {
        ModuleSpecifierCollector::new()
    };
    collector.visit_program(&result.program);
    let stars = collector
        .empty_stars
        .into_iter()
        .filter_map(|candidate| EmptyVueStar::capture(source, &result.program.comments, candidate))
        .collect();
    let mut occurrences = collector.specifiers;
    if source_type.is_javascript() {
        super::jsdoc::collect(source, &result.program.comments, &mut occurrences);
    }
    ParsedRewriteSyntax {
        occurrences,
        stars,
        recovered: false,
    }
}

/// The exact bytes a parse read, without retaining them.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct SourceIdentity {
    len: usize,
    hash: u128,
}

impl SourceIdentity {
    fn of(source: &str) -> Self {
        Self {
            len: source.len(),
            hash: xxhash_rust::xxh3::xxh3_128(source.as_bytes()),
        }
    }
}

/// One retained module specifier literal: the span of its contents.
#[derive(Clone, Copy, Debug)]
struct RetainedLiteral {
    start: u32,
    end: u32,
    mode: crate::PackageResolutionMode,
}

/// A star-capturing rewrite parse retained by its registration.
///
/// It answers only for the exact bytes and `SourceType` it parsed; any other
/// text must be parsed again ([`ModuleRewriteSyntax::reusable_for`]). A
/// literal is twelve bytes of span; its parser-decoded spelling is kept apart
/// and only when it differs from the authored bytes.
#[derive(Debug)]
pub struct ModuleRewriteSyntax {
    source_type: SourceType,
    source: SourceIdentity,
    literals: Box<[RetainedLiteral]>,
    /// Decoded spellings that differ from the authored bytes, by literal index.
    decoded: Box<[(usize, String)]>,
    stars: Box<[EmptyVueStar]>,
    pub recovered: bool,
}

impl ModuleRewriteSyntax {
    /// Retain a star-capturing parse of `source`.
    pub fn retain(
        source: &str,
        source_type: SourceType,
        occurrences: Vec<SpanOccurrence>,
        stars: &[EmptyVueStar],
        recovered: bool,
    ) -> Self {
        let mut literals = Vec::with_capacity(occurrences.len());
        let mut decoded = Vec::new();
        for (index, (start, end, specifier, mode)) in occurrences.into_iter().enumerate() {
            if source.get(start as usize..end as usize) != Some(specifier.as_str()) {
                decoded.push((index, specifier));
            }
            literals.push(RetainedLiteral { start, end, mode });
        }
        Self {
            source_type,
            source: SourceIdentity::of(source),
            literals: literals.into_boxed_slice(),
            decoded: decoded.into_boxed_slice(),
            stars: stars.into(),
            recovered,
        }
    }

    /// Whether this parse read exactly `source` as `source_type`.
    pub fn reusable_for(&self, source: &str, source_type: SourceType) -> bool {
        self.source_type == source_type && self.source == SourceIdentity::of(source)
    }

    /// The literals in rewrite order, as a fresh parse of `source` reports them.
    pub fn occurrences<'a>(
        &'a self,
        source: &'a str,
    ) -> impl Iterator<Item = (u32, u32, &'a str, crate::PackageResolutionMode)> + 'a {
        let mut decoded = self.decoded.iter().peekable();
        self.literals
            .iter()
            .enumerate()
            .filter_map(move |(index, literal)| {
                let specifier = match decoded.next_if(|(known, _)| *known == index) {
                    Some((_, specifier)) => specifier.as_str(),
                    None => source.get(literal.start as usize..literal.end as usize)?,
                };
                Some((literal.start, literal.end, specifier, literal.mode))
            })
    }

    pub fn stars(&self) -> Vec<EmptyVueStar> {
        self.stars.to_vec()
    }

    /// The first span of each specifier and mode, in rewrite order.
    pub fn first_occurrences(&self, source: &str) -> ModuleSpecifierSpans {
        let mut seen = FxHashSet::default();
        self.occurrences(source)
            .filter(|(_, _, specifier, mode)| seen.insert((*specifier, *mode)))
            .map(|(start, end, specifier, mode)| {
                ModuleSpecifierSpan::new(source, start, end, String::from(specifier), mode)
            })
            .collect()
    }

    /// The first occurrence of each specifier and mode in source order: what
    /// `ImportRewriter::collect_all_specifier_occurrences` parses `source` for.
    pub fn dependency_occurrences(
        &self,
        source: &str,
    ) -> Vec<(String, crate::PackageResolutionMode)> {
        let mut spans = self
            .occurrences(source)
            .map(|(start, end, specifier, mode)| (start, end, String::from(specifier), mode))
            .collect::<Vec<_>>();
        // `collect_specifier_spans` orders literals by offset; a recovered
        // list already is in that order.
        spans.sort_by_key(|occurrence| occurrence.0);
        deduplicate_specifier_occurrences(&spans)
    }

    /// Every specifier literal of the rewritten text, from this parse and the
    /// literals the rewrite replaced (`replaced`, by original start offset).
    /// `None` when the parse recovered from a fatal error: only a parse of the
    /// rewritten text then knows what its own recovery keeps.
    pub fn rewritten_specifiers<'a>(
        &'a self,
        source: &'a str,
        replaced: &'a ReplacedLiterals,
    ) -> Option<impl Iterator<Item = &'a str> + 'a> {
        (!self.recovered).then(|| {
            self.occurrences(source)
                .map(|(start, _, specifier, _)| replaced.get(start).unwrap_or(specifier))
        })
    }
}

/// The decoded value each replaced literal holds after a rewrite, keyed by
/// the literal's original start offset.
#[derive(Debug, Default)]
pub struct ReplacedLiterals(Vec<(u32, String)>);

impl ReplacedLiterals {
    pub fn push(&mut self, start: u32, value: String) {
        self.0.push((start, value));
    }

    pub fn finish(&mut self) {
        self.0.sort_unstable_by_key(|(start, _)| *start);
    }

    fn get(&self, start: u32) -> Option<&str> {
        let index = self
            .0
            .binary_search_by_key(&start, |(known, _)| *known)
            .ok()?;
        self.0.get(index).map(|(_, value)| value.as_str())
    }
}
