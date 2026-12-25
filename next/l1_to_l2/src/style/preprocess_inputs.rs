//! Original requests for project-owned upstream preprocessors.
//!
//! These facts select no replacement evaluator and never apply the literal
//! emitter's admission grammar. Variables, mixins, interpolation, nesting and
//! malformed stylesheet bytes pass unchanged to the owning upstream provider.

use vize_ir_l1::{
    container::{BlockAttr, vue::StyleView},
    css::{AuthoredClasses, lang::StyleLanguage},
};
use vize_shared_lib::SourceBlock;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PreprocessorInputIssue {
    Language,
    ExternalSource,
}

/// Borrowed original input; only a genuine descriptor style can construct it.
/// Plain CSS yields no preprocessor request. No class-completeness or syntax
/// success is required to send the original body to its upstream provider.
pub struct OriginalPreprocessorInput<'o, 'a> {
    style: StyleView<'o, 'a>,
    language: StyleLanguage,
}

impl<'o, 'a> OriginalPreprocessorInput<'o, 'a> {
    pub fn from_style(style: StyleView<'o, 'a>) -> Result<Option<Self>, PreprocessorInputIssue> {
        if style.attrs().iter().any(|attr| attr.name == "src") {
            return Err(PreprocessorInputIssue::ExternalSource);
        }
        let language = vize_ir_l1::container::lang::style_lang(
            style
                .attrs()
                .iter()
                .find(|attr| attr.name == "lang")
                .and_then(|attr| attr.value),
        )
        .map_err(|_| PreprocessorInputIssue::Language)?;
        if language == StyleLanguage::Css {
            return Ok(None);
        }
        Ok(Some(Self { style, language }))
    }

    pub fn block(&self) -> SourceBlock<'a> {
        self.style.block()
    }

    pub fn source(&self) -> &'a str {
        self.block().source()
    }

    pub fn language(&self) -> StyleLanguage {
        self.language
    }

    pub fn upstream_language(&self) -> &'static str {
        vize_ir_l1::container::lang::style_name(self.language)
    }

    pub fn attrs(&self) -> &'o [BlockAttr<'a>] {
        self.style.attrs()
    }

    pub fn container_index(&self) -> usize {
        self.style.container_index()
    }

    pub fn style_index(&self) -> usize {
        self.style.style_index()
    }

    /// Existing CLI location convention: one-based line, counting LF bytes.
    pub fn first_line(&self) -> usize {
        self.block()
            .root_source()
            .get(..self.block().start() as usize)
            .map_or(1, |prefix| {
                prefix.bytes().filter(|byte| *byte == b'\n').count() + 1
            })
    }

    /// Existing original-language facts, with their unchanged completeness.
    /// This optional query performs that reader's original parse/allocation;
    /// request construction itself does not parse the stylesheet body.
    pub fn authored_classes(&self) -> Option<AuthoredClasses> {
        self.language.authored_classes(self.source())
    }

    #[cfg(feature = "original-style-bindings")]
    pub fn binding_calls(&self) -> impl Iterator<Item = vize_ir_l1::css::bind::StyleBinding<'a>> {
        self.style.binding_calls()
    }

    pub fn source_version(&self) -> OriginalPreprocessorVersion<'a> {
        OriginalPreprocessorVersion {
            block: self.block(),
            container_index: self.container_index(),
            style_index: self.style_index(),
            language: self.language,
        }
    }

    /// Associate an external provider's response with this exact request.
    /// This grants source custody only, not successful evaluation, CSS grammar
    /// admission, composed maps or complete authored class facts.
    pub fn associate_result<T>(&self, result: T) -> UpstreamPreprocessorResult<'a, T> {
        UpstreamPreprocessorResult {
            version: self.source_version(),
            result,
        }
    }
}

/// Immutable whole-source and selected-style identity, with no raw constructor.
#[derive(Debug, Clone, Copy)]
pub struct OriginalPreprocessorVersion<'a> {
    block: SourceBlock<'a>,
    container_index: usize,
    style_index: usize,
    language: StyleLanguage,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PreprocessorResultIssue {
    SourceVersion,
    StyleSelection,
}

impl OriginalPreprocessorVersion<'_> {
    pub fn check(
        &self,
        input: &OriginalPreprocessorInput<'_, '_>,
    ) -> Result<(), PreprocessorResultIssue> {
        if !core::ptr::eq(self.block.root_source(), input.block().root_source()) {
            return Err(PreprocessorResultIssue::SourceVersion);
        }
        if self.block.span() != input.block().span()
            || !core::ptr::eq(self.block.source(), input.source())
            || self.container_index != input.container_index()
            || self.style_index != input.style_index()
            || self.language != input.language()
        {
            return Err(PreprocessorResultIssue::StyleSelection);
        }
        Ok(())
    }
}

/// A provider response stamped at the original request boundary.
/// Consumers must check the current original input before applying it.
pub struct UpstreamPreprocessorResult<'a, T> {
    version: OriginalPreprocessorVersion<'a>,
    result: T,
}

impl<T> UpstreamPreprocessorResult<'_, T> {
    pub fn for_input(
        &self,
        input: &OriginalPreprocessorInput<'_, '_>,
    ) -> Result<&T, PreprocessorResultIssue> {
        self.version.check(input)?;
        Ok(&self.result)
    }

    /// Dropping the source proof exposes only the raw upstream response.
    pub fn into_unchecked_result(self) -> T {
        self.result
    }
}

#[cfg(test)]
mod tests;
