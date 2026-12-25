//! Rewrites that keep the parse of a module for another pass over the same bytes.

use oxc_span::SourceType;
use vize_carton::String;
use vize_typechecker_projector::import_syntax::{ParsedRewriteSyntax, parse_rewrite_syntax};

use super::{
    ImportRewriter, ModuleRewriteSyntax, ReplacedLiterals, RewriteSyntaxMode, SyntaxRewrite,
};

impl ImportRewriter {
    /// A star-capturing rewrite whose parse is retained for, or replayed
    /// from, another pass over the same bytes (see [`RewriteSyntaxMode`]).
    pub(super) fn rewrite_with_syntax<F>(
        &self,
        source: &str,
        source_type: SourceType,
        rewrite_specifier: F,
        mode: RewriteSyntaxMode<'_>,
    ) -> SyntaxRewrite
    where
        F: Fn(&str, crate::PackageResolutionMode) -> Option<String>,
    {
        if let RewriteSyntaxMode::Adopt(syntax) = mode {
            if !syntax.reusable_for(source, source_type) {
                let retain = RewriteSyntaxMode::Retain;
                return self.rewrite_with_syntax(source, source_type, rewrite_specifier, retain);
            }
            let mut replaced = ReplacedLiterals::default();
            let result = self.rewrite_literals(
                source,
                syntax.occurrences(source),
                |_, _, path, mode| rewrite_specifier(path, mode),
                Some(&mut replaced),
            );
            return SyntaxRewrite {
                result,
                stars: syntax.stars(),
                syntax: Some(syntax),
                replaced,
            };
        }
        if let RewriteSyntaxMode::Reuse(Some(syntax)) = &mode
            && syntax.reusable_for(source, source_type)
        {
            vize_carton::micro_count!("canon.import_rewriter.rewrite_parse.reused.calls", 1);
            let result = self.rewrite_literals(
                source,
                syntax.occurrences(source),
                |_, _, path, mode| rewrite_specifier(path, mode),
                None,
            );
            return SyntaxRewrite::without_syntax(result, syntax.stars());
        }

        let parsed = parse_rewrite_syntax(source, source_type, true);
        let retain = matches!(mode, RewriteSyntaxMode::Retain);
        let mut replaced = ReplacedLiterals::default();
        let result = self.rewrite_literals(
            source,
            parsed
                .occurrences
                .iter()
                .map(|(start, end, path, mode)| (*start, *end, path.as_str(), *mode)),
            |_, _, path, mode| rewrite_specifier(path, mode),
            retain.then_some(&mut replaced),
        );
        let ParsedRewriteSyntax {
            occurrences,
            stars,
            recovered,
        } = parsed;
        let syntax = retain.then(|| {
            ModuleRewriteSyntax::retain(source, source_type, occurrences, &stars, recovered)
        });
        SyntaxRewrite {
            result,
            stars,
            syntax,
            replaced,
        }
    }
}

#[cfg(test)]
mod tests;
