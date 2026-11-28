// Both original parser configurations retain their entire parse result here.
{
    // The 0.142 parser left `import`/`export` placement to semantic analysis; the embedding
    // goals report it as an invalid module context, without a parser diagnostic.
    let mut parsed = parsed;
    parsed.diagnostics.retain(|diagnostic| !crate::diagnostics::is_nested_module_declaration(diagnostic));
    let hole = if parsed.is_flow_language {
        Some(EmbeddingHole::UnsupportedFlow)
    } else if parsed.fatal_error || parsed.diagnostics.has_errors() {
        Some(EmbeddingHole::Syntax)
    } else {
        shapes::shape_hole(&parsed.program, self.goal, self.content_span).or_else(|| {
            (self.goal != EmbeddingGoal::Expr)
                .then(|| shapes::context_hole(&parsed.program))
                .flatten()
        })
    };
    EmbeddingObservation {
        allocator: self.allocator,
        content: self.content,
        source_type: self.source_type,
        goal: self.goal,
        content_span: self.content_span,
        parsed,
        options,
        hole,
    }
}
