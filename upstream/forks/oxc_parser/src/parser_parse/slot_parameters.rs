//! Direct, original-source template parameter goals. No wrapper or retry.

use std::any::Any;

use oxc_ast::ast::FormalParameters;
use oxc_diagnostics::Diagnostics;

use oxc_data_structures::brands::{BrandOrigin, BrandScope, Unbranded};

use crate::{
    Parser, ParserConfig, ParserDiagnostic, ParserImpl,
    config::{NoTokensParserConfig, RuntimeParserConfig, TokensParserConfig},
    diagnostics,
    lexer::Kind,
};

impl<'a, C: ParserConfig> Parser<'a, C> {
    /// Parse the entire original source as an arrow-function parameter list,
    /// retaining original spans, binding defaults, rest and TS annotations.
    /// This goal has an EOF delimiter; it adds no synthetic source or AST.
    pub fn parse_slot_parameters(self) -> Result<FormalParameters<'a>, Diagnostics> {
        self.parse_template_parameters(false)
    }

    /// Parse a Vue v-for alias list from its original source, without the
    /// enclosing tuple parentheses or `in`/`of` iterable. Unlike a slot's
    /// parameter list, this goal permits omitted alias positions. Elisions
    /// contribute no items; every retained binding keeps its authored span.
    /// Rest-last and trailing-comma restrictions remain in force.
    pub fn parse_v_for_parameters(self) -> Result<FormalParameters<'a>, Diagnostics> {
        self.parse_template_parameters(true)
    }

    fn parse_template_parameters(
        self,
        allow_elisions: bool,
    ) -> Result<FormalParameters<'a>, Diagnostics> {
        let config: &dyn Any = &self.config;
        if config.is::<NoTokensParserConfig>() {
            parse_no_tokens(
                self.allocator,
                self.source_text,
                self.source_type,
                self.options,
                allow_elisions,
            )
        } else if config.is::<TokensParserConfig>() {
            parse_tokens(
                self.allocator,
                self.source_text,
                self.source_type,
                self.options,
                allow_elisions,
            )
        } else if let Some(&config) = config.downcast_ref::<RuntimeParserConfig>() {
            parse_runtime(
                self.allocator,
                self.source_text,
                self.source_type,
                self.options,
                config,
                allow_elisions,
            )
        } else {
            ParserImpl::<C>::parse_template_parameters(
                self.allocator,
                self.source_text,
                self.source_type,
                self.options,
                self.config,
                allow_elisions,
            )
        }
    }
}

// Stock goals remain provider-instantiated, as the ordinary expression entry.
macro_rules! stock_goal {
    ($name:ident, $config:ident) => {
        #[inline(never)]
        fn $name<'a>(
            allocator: &'a oxc_allocator::Allocator,
            source: &'a str,
            source_type: oxc_span::SourceType,
            options: crate::ParseOptions,
            allow_elisions: bool,
        ) -> Result<FormalParameters<'a>, Diagnostics> {
            ParserImpl::<$config>::parse_template_parameters(
                allocator,
                source,
                source_type,
                options,
                $config,
                allow_elisions,
            )
        }
    };
}
stock_goal!(parse_no_tokens, NoTokensParserConfig);
stock_goal!(parse_tokens, TokensParserConfig);

#[inline(never)]
fn parse_runtime<'a>(
    allocator: &'a oxc_allocator::Allocator,
    source: &'a str,
    source_type: oxc_span::SourceType,
    options: crate::ParseOptions,
    config: RuntimeParserConfig,
    allow_elisions: bool,
) -> Result<FormalParameters<'a>, Diagnostics> {
    ParserImpl::<RuntimeParserConfig>::parse_template_parameters(
        allocator,
        source,
        source_type,
        options,
        config,
        allow_elisions,
    )
}

/// `Result<T, E>` is only [`Unbranded`] if `T` and `E` are; both are from other crates.
struct TemplateParametersReturn<'a>(Result<FormalParameters<'a>, Diagnostics>);

// SAFETY: `TemplateParametersReturn` meets `Unbranded`'s contract.
// `FormalParameters` and `Diagnostics` don't name `BrandOrigin` or `Brand`,
// or any type which does, and they don't contain a `dyn Trait + 'a`.
// `FormalParameters`'s lifetime is the lifetime of the arena. Nothing uses it as a brand.
unsafe impl Unbranded for TemplateParametersReturn<'_> {
    type WithLifetime<'a> = TemplateParametersReturn<'a>;
}

impl<'a, C: ParserConfig> ParserImpl<'a, C> {
    fn parse_template_parameters(
        allocator: &'a oxc_allocator::Allocator,
        source_text: &'a str,
        source_type: oxc_span::SourceType,
        options: crate::ParseOptions,
        config: C,
        allow_elisions: bool,
    ) -> Result<FormalParameters<'a>, Diagnostics> {
        BrandOrigin::scope_within(|brand_origin, brand_scope: BrandScope<'_, 'a>| {
            let parser =
                ParserImpl::new(allocator, source_text, source_type, options, config, brand_origin);
            let ret = parser.parse_template_parameters_impl(allow_elisions);
            brand_scope
                .extend_lifetime::<TemplateParametersReturn>(TemplateParametersReturn(ret))
                .0
        })
    }

    fn parse_template_parameters_impl(
        mut self,
        allow_elisions: bool,
    ) -> Result<FormalParameters<'a>, Diagnostics> {
        self.token = self.lexer.first_token_without_hashbang();
        let parameters = self.parse_template_parameter_items(allow_elisions);
        if self.fatal_error.is_none() && !self.at(Kind::Eof) {
            self.error(diagnostics::unexpected_token(self.cur_token().span()));
        }
        if let Some(fatal) = self.fatal_error.take() {
            return Err(fatal.error.into_diagnostic().into());
        }
        self.check_unfinished_errors();
        let errors = self
            .lexer
            .errors
            .into_iter()
            .chain(self.errors)
            .map(ParserDiagnostic::into_diagnostic)
            .collect::<Diagnostics>();
        if errors.is_empty() { Ok(parameters) } else { Err(errors) }
    }
}

#[cfg(test)]
mod tests;
