//! Original Sass, SCSS, Less and Stylus products for a bounded literal grammar.
//!
//! The selected L1 dialect owns the tree used by compilation, structural tools
//! and class discovery. A compiler refusal preserves the other observations.

use vize_l0::{SourceBlock, String};
use vize_l1::css::{
    AuthoredClasses,
    lang::{OriginalStyleStructure, StyleLanguage, StyleObservation},
};
use vize_l1_to_l2::style::lower_literal_preprocessor_style;
pub use vize_l1_to_l2::style::{LiteralStyleProgram, LiteralStyleRefusal};
use vize_l4::{module::ScopeId, targets::css_rules, write::EmitDocument};

pub struct PreprocessorProducts<'a> {
    block: SourceBlock<'a>,
    language: StyleLanguage,
    observation: StyleObservation<'a>,
    program: Result<LiteralStyleProgram<'a>, LiteralStyleRefusal>,
}

impl<'a> PreprocessorProducts<'a> {
    /// Select the original style's registry-resolved preprocessor dialect.
    /// This does not grant component/module/binding compilation authority.
    pub fn from_style(
        style: vize_l1::container::vue::StyleView<'_, 'a>,
    ) -> Result<Self, LiteralStyleRefusal> {
        Self::from_style_with(style, |_| ()).map(|(products, ())| products)
    }

    pub fn from_style_with<R>(
        style: vize_l1::container::vue::StyleView<'_, 'a>,
        visit: impl FnOnce(OriginalStyleStructure<'_, 'a>) -> R,
    ) -> Result<(Self, R), LiteralStyleRefusal> {
        let language = vize_l1::container::lang::style_lang(
            style
                .attrs()
                .iter()
                .find(|attr| attr.name == "lang")
                .and_then(|attr| attr.value),
        )
        .map_err(|_| LiteralStyleRefusal::Language)?;
        Self::read_with(language, style.block(), visit)
    }

    /// The explicit block remains borrowed from its original whole-file owner.
    pub fn read(
        language: StyleLanguage,
        block: SourceBlock<'a>,
    ) -> Result<Self, LiteralStyleRefusal> {
        Self::read_with(language, block, |_| ()).map(|(products, ())| products)
    }

    fn read_with<R>(
        language: StyleLanguage,
        block: SourceBlock<'a>,
        visit: impl FnOnce(OriginalStyleStructure<'_, 'a>) -> R,
    ) -> Result<(Self, R), LiteralStyleRefusal> {
        if language == StyleLanguage::Css {
            return Err(LiteralStyleRefusal::Language);
        }
        let (observation, (program, result)) =
            StyleObservation::read_with_product(language, block, |structure| {
                (
                    lower_literal_preprocessor_style(structure),
                    visit(structure),
                )
            });
        Ok((
            Self {
                block,
                language,
                observation,
                program,
            },
            result,
        ))
    }

    pub fn block(&self) -> SourceBlock<'a> {
        self.block
    }

    pub fn language(&self) -> StyleLanguage {
        self.language
    }

    pub fn observation(&self) -> &StyleObservation<'a> {
        &self.observation
    }

    pub fn program(&self) -> Result<&LiteralStyleProgram<'a>, LiteralStyleRefusal> {
        self.program.as_ref().map_err(|issue| *issue)
    }

    pub fn classes(&self) -> Option<&AuthoredClasses> {
        self.observation.authored_classes()
    }

    /// Emit the complete lowered stylesheet, or return its original refusal.
    pub fn css(&self) -> Result<String, LiteralStyleRefusal> {
        self.program().map(css_rules::emit)
    }

    /// Emit through the same L4 writer with optional scope and original links.
    /// Maps can be requested from the returned document using the original file.
    pub fn document(
        &self,
        scope: Option<ScopeId<'_>>,
        trim: bool,
        source_map: bool,
    ) -> Result<EmitDocument, LiteralStyleRefusal> {
        let program = self.program()?;
        let mut document = EmitDocument::new(source_map);
        match scope {
            Some(scope) => css_rules::append_scoped(&mut document, program, scope, trim),
            None => css_rules::append(&mut document, program),
        }
        Ok(document)
    }
}
