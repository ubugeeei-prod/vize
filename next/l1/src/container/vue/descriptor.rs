//! Source-owned admission for the first ordinary Vue 3 JS/TS SFC family.
//!
//! Capture records stay public; only the original splitter can create this
//! owner or its admitted views. No JavaScript/template syntax is parsed here.

use vize_shared_lib::config::{VueDialect, VueVersion};
use vize_shared_lib::{Allocator, FileDialect, SourceBlock, SourceRoot, Span, Vec};

use super::super::{Container, ContainerError};
use crate::{embed::Lang, markup::htmlish::parse::SurfaceParseOptions};

mod policy;
mod template;
pub(super) mod vue1;
pub(super) mod vue2;
pub use template::{TemplateFrameNameRefusal, TemplateFrameNames, TemplateView};
use template::{TemplateNamePair, TemplateSelection};
pub use vue1::{Vue1DescriptorObservation, Vue1DescriptorRefusal, Vue1TemplateView};
pub use vue2::{
    Vue2DescriptorExpressionPool, Vue2DescriptorObservation, Vue2DescriptorRefusal,
    Vue2RetainedTemplateView, Vue2TemplateView,
};
#[cfg(test)]
mod style_tests;
#[cfg(test)]
mod tests;

/// Explicit file policy, retained even when the observation is rejected.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DescriptorOptions {
    pub version: VueVersion,
    pub dialect: VueDialect,
    pub template: SurfaceParseOptions,
}

impl DescriptorOptions {
    /// Collapse the compatibility input fields and the container-selected
    /// language into the one descriptor retained for this file.
    #[must_use]
    pub const fn resolve(self, lang: Lang) -> FileDialect {
        FileDialect::component(self.version, self.dialect, self.template.syntax, lang)
    }
}

/// Why the first bounded descriptor family cannot admit this original input.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DescriptorIssueCode {
    UnsupportedVersion,
    UnsupportedDialect,
    UnsupportedOptions,
    UnsupportedBlock,
    UnsupportedBlockSpelling,
    UnsupportedAttribute,
    DuplicateAttribute,
    AmbiguousAttribute,
    UnsupportedSetupValue,
    ExternalSource,
    EncodedLanguage,
    UnsupportedLanguage,
    LanguageMismatch,
    DuplicateRole,
    UnsupportedBoundary,
    InvalidSourceFrame,
    MissingComponentBlock,
    UnsupportedScript,
    UnsupportedStyle,
}

/// Original block index and authored evidence for a descriptor refusal.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DescriptorIssue {
    pub code: DescriptorIssueCode,
    pub container_index: Option<usize>,
    pub span: Span,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScriptRole {
    Ordinary,
    Setup,
}

#[derive(Debug, Clone, Copy)]
struct Selection<'a> {
    index: usize,
    block: SourceBlock<'a>,
    lang: Lang,
}

#[derive(Debug, Clone, Copy)]
struct StyleSelection<'a> {
    index: usize,
    block: SourceBlock<'a>,
}

/// Complete original observation. Fields and all admission constructors are private.
///
/// Capture data cannot be promoted into admission:
/// ```compile_fail
/// use vize_shared_lib::Allocator;
/// use vize_ir_l1::container::{ContainerFormat, Vue};
/// use vize_ir_l1::container::vue::L1Ir;
/// let arena = Allocator::default();
/// let capture = Vue.split(&arena, "<script>x</script>");
/// let owner = L1Ir::from_container(capture);
/// ```
/// Nor can its retained original capture be mutated:
/// ```compile_fail
/// use vize_ir_l1::container::vue::L1Ir;
/// fn change(l1ir: &mut L1Ir<'_>) {
///     l1ir.container().blocks.clear();
/// }
/// ```
/// An admitted view itself has no public constructor:
/// ```compile_fail
/// use vize_ir_l1::container::vue::{AdmittedDescriptor, L1Ir};
/// fn forge(l1ir: &L1Ir<'_>) {
///     let view = AdmittedDescriptor { l1ir, root: l1ir.root().unwrap() };
/// }
/// ```
/// Setup-only TypeScript determines the template's language:
/// ```
/// use vize_shared_lib::{Allocator, config::{VueDialect, VueVersion}};
/// use vize_ir_l1::{container::Vue, embed::Lang, markup::SurfaceParseOptions};
/// use vize_ir_l1::container::vue::DescriptorOptions;
/// let arena = Allocator::default();
/// let source = "<template>{{ x }}</template><script setup lang=ts>const x=1</script>";
/// let options = DescriptorOptions {
///     version: VueVersion::V3, dialect: VueDialect::Vue,
///     template: SurfaceParseOptions::default(),
/// };
/// let owner = Vue.observe_descriptor(&arena, source, options);
/// let view = owner.admitted().expect("original supported descriptor");
/// assert!(view.ordinary().is_none());
/// assert_eq!(view.template_lang(), Lang::Ts);
/// assert_eq!(view.setup().unwrap().container_index(), 1);
/// ```
pub struct L1Ir<'a> {
    container: Container<'a>,
    root: Option<SourceRoot<'a>>,
    options: DescriptorOptions,
    dialect: FileDialect,
    issues: Vec<'a, DescriptorIssue>,
    ordinary: Option<Selection<'a>>,
    setup: Option<Selection<'a>>,
    template: Option<TemplateSelection<'a>>,
    styles: Vec<'a, StyleSelection<'a>>,
}

// The retained descriptor is an internal ownership improvement. Preserve the
// pre-existing complete Debug representation consumed by compatibility oracles.
impl core::fmt::Debug for L1Ir<'_> {
    fn fmt(&self, formatter: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        formatter
            .debug_struct("DescriptorObservation")
            .field("container", &self.container)
            .field("root", &self.root)
            .field("options", &self.options)
            .field("issues", &self.issues)
            .field("ordinary", &self.ordinary)
            .field("setup", &self.setup)
            .field("template", &self.template)
            .field("styles", &self.styles)
            .finish()
    }
}

impl<'a> L1Ir<'a> {
    pub fn source(&self) -> &'a str {
        self.container.source
    }
    pub fn root(&self) -> Option<SourceRoot<'a>> {
        self.root
    }
    pub fn container(&self) -> &Container<'a> {
        &self.container
    }
    pub fn options(&self) -> DescriptorOptions {
        self.options
    }
    /// The complete file dialect resolved once during descriptor observation.
    pub const fn dialect(&self) -> FileDialect {
        self.dialect
    }
    pub fn issues(&self) -> &[DescriptorIssue] {
        &self.issues
    }

    /// Borrow admission from this exact original owner, never from a capture copy.
    pub fn admitted(&self) -> Result<AdmittedDescriptor<'_, 'a>, DescriptorRefusal<'_>> {
        if let Some(root) = self.root
            && self.issues.is_empty()
            && self.container.errors.is_empty()
        {
            Ok(AdmittedDescriptor { l1ir: self, root })
        } else {
            Err(DescriptorRefusal {
                issues: &self.issues,
                errors: &self.container.errors,
            })
        }
    }
}

/// Both native policy issues and unchanged original splitter diagnostics.
#[derive(Debug, Clone, Copy)]
pub struct DescriptorRefusal<'o> {
    issues: &'o [DescriptorIssue],
    errors: &'o [ContainerError],
}

impl DescriptorRefusal<'_> {
    pub fn issues(&self) -> &[DescriptorIssue] {
        self.issues
    }
    pub fn errors(&self) -> &[ContainerError] {
        self.errors
    }
}

/// Opaque, read-only capability borrowing its original descriptor observation.
#[derive(Debug, Clone, Copy)]
pub struct AdmittedDescriptor<'o, 'a> {
    l1ir: &'o L1Ir<'a>,
    root: SourceRoot<'a>,
}

impl<'o, 'a> AdmittedDescriptor<'o, 'a> {
    pub fn root(self) -> SourceRoot<'a> {
        self.root
    }
    pub fn source(self) -> &'a str {
        self.l1ir.source()
    }
    pub fn ordinary(self) -> Option<ScriptView<'o, 'a>> {
        self.l1ir.ordinary.map(|selected| ScriptView {
            l1ir: self.l1ir,
            selected,
            role: ScriptRole::Ordinary,
        })
    }
    pub fn setup(self) -> Option<ScriptView<'o, 'a>> {
        self.l1ir.setup.map(|selected| ScriptView {
            l1ir: self.l1ir,
            selected,
            role: ScriptRole::Setup,
        })
    }
    pub fn template(self) -> Option<TemplateView<'o, 'a>> {
        self.l1ir.template.as_ref().map(|selected| TemplateView {
            l1ir: self.l1ir,
            selected,
        })
    }
    /// Opaque style sources in authored order; this grants no CSS semantics.
    pub fn styles(self) -> impl ExactSizeIterator<Item = StyleView<'o, 'a>> {
        self.l1ir
            .styles
            .iter()
            .copied()
            .map(move |selected| StyleView {
                l1ir: self.l1ir,
                selected,
            })
    }
    /// Matching real script roles determine template language; no scripts means JS.
    pub fn template_lang(self) -> Lang {
        self.l1ir.dialect.lang()
    }
    /// The same resolved descriptor every downstream level consumes.
    pub const fn dialect(self) -> FileDialect {
        self.l1ir.dialect
    }
}

/// Authentic script role and checked authored content; first policy is JS/TS Module.
#[derive(Debug, Clone, Copy)]
pub struct ScriptView<'o, 'a> {
    l1ir: &'o L1Ir<'a>,
    selected: Selection<'a>,
    role: ScriptRole,
}

impl<'a> ScriptView<'_, 'a> {
    pub fn source(&self) -> &'a str {
        self.l1ir.source()
    }
    pub fn container_index(&self) -> usize {
        self.selected.index
    }
    pub fn block(&self) -> SourceBlock<'a> {
        self.selected.block
    }
    pub fn lang(&self) -> Lang {
        self.selected.lang
    }
    pub fn role(&self) -> ScriptRole {
        self.role
    }
}

/// Checked original style content and unchanged attributes, without CSS parsing.
/// `lang`, `scoped` and `module` are raw source metadata, not resolved profiles.
///
/// A public capture cannot forge an original style capability:
/// ```compile_fail
/// use vize_ir_l1::container::vue::{L1Ir, StyleView};
/// fn forge(l1ir: &L1Ir<'_>) {
///     let view = StyleView { l1ir, selected: todo!() };
/// }
/// ```
#[derive(Debug, Clone, Copy)]
pub struct StyleView<'o, 'a> {
    l1ir: &'o L1Ir<'a>,
    selected: StyleSelection<'a>,
}

impl<'o, 'a> StyleView<'o, 'a> {
    pub fn source(&self) -> &'a str {
        self.l1ir.source()
    }
    pub fn container_index(&self) -> usize {
        self.selected.index
    }
    /// The style ordinal in the original descriptor, including plain CSS.
    /// The private selections are recorded in authored container order.
    pub fn style_index(&self) -> usize {
        self.l1ir
            .styles
            .iter()
            .take_while(|style| style.index < self.selected.index)
            .count()
    }
    pub fn block(&self) -> SourceBlock<'a> {
        self.selected.block
    }
    #[expect(
        clippy::indexing_slicing,
        reason = "Only the original splitter records indices; the owner exposes no mutable blocks"
    )]
    pub fn original_block(&self) -> &'o crate::container::Block<'a> {
        &self.l1ir.container.blocks[self.selected.index]
    }
    pub fn attrs(&self) -> &'o [crate::container::BlockAttr<'a>] {
        &self.original_block().attrs
    }
}

pub(super) fn observe<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    options: DescriptorOptions,
) -> L1Ir<'a> {
    let mut state = policy::Policy::new(allocator, source, options);
    let container = super::split_with(
        allocator,
        source,
        |index, block, uncertain, self_closing, closing| {
            state.record(index, block, uncertain, self_closing, closing);
        },
    );
    state.finish();
    let dialect = options.resolve(state.lang());
    L1Ir {
        container,
        root: state.root,
        options,
        dialect,
        issues: state.issues,
        ordinary: state.ordinary,
        setup: state.setup,
        template: state.template,
        styles: state.styles,
    }
}

/// Original-source geometry for the bounded, default-policy template-only SFC.
/// Its sole optional attribute is canonical `lang=html`.
/// No public capture or caller coordinates can construct this owner. It grants
/// no template grammar, Component/File, or compiler acceptance capability.
///
/// ```compile_fail
/// use vize_ir_l1::container::vue::TemplateOnlyDescriptor;
/// let forged = TemplateOnlyDescriptor { block: todo!(), opening: todo!(), closing: todo!(), lang: todo!() };
/// ```
#[derive(Debug)]
pub struct TemplateOnlyDescriptor<'a> {
    block: SourceBlock<'a>,
    opening: Span,
    closing: Span,
    lang: Option<&'a str>,
}

impl<'a> TemplateOnlyDescriptor<'a> {
    pub fn block(&self) -> SourceBlock<'a> {
        self.block
    }
    pub fn open_tag(&self) -> Span {
        self.opening
    }
    pub fn close_tag(&self) -> Span {
        self.closing
    }
    pub fn lang(&self) -> Option<&'a str> {
        self.lang
    }
}

pub(super) fn observe_template_only(source: &str) -> Option<TemplateOnlyDescriptor<'_>> {
    let root = SourceRoot::new(source).ok()?;
    let start = source.len() - source.trim_ascii_start().len();
    let mut attr_count = 0;
    let mut lang = None;
    let mut canonical_attrs = true;
    let opening = super::scan::read_open_boundary(source, start, |attr| {
        attr_count += 1;
        if attr_count == 1
            && attr.name == "lang"
            && attr
                .value
                .is_some_and(|lang| crate::container::lang::is_html_template(Some(lang)))
        {
            lang = attr.value;
        } else {
            canonical_attrs = false;
        }
    })
    .ok()??;
    if opening.name != "template" || opening.self_closing || !canonical_attrs {
        return None;
    }
    // Only whitespace may follow the closing tag, which holds no other `<`:
    // refuse a later block from the end before scanning the whole template.
    let end = source.trim_ascii_end().len();
    let last_tag = memchr::memrchr(b'<', source.as_bytes().get(..end)?)?;
    if super::scan::close_at(source.as_bytes(), last_tag, "template")?.end() != end {
        return None;
    }
    let content_start = opening.end;
    let (content_end, closing, uncertain) = super::scan::find_template_close(source, content_start);
    let closing = closing?;
    if uncertain || !source.get(closing.end()..)?.trim_ascii().is_empty() {
        return None;
    }
    let content = source.get(content_start..content_end)?;
    Some(TemplateOnlyDescriptor {
        block: root.block(content, content_start as u32).ok()?,
        opening: Span::new(start as u32, content_start as u32),
        closing: Span::new(closing.start() as u32, closing.end() as u32),
        lang,
    })
}

#[cfg(test)]
mod template_only_tests;

#[cfg(feature = "independent-style-blocks")]
mod style_blocks;
#[cfg(feature = "independent-style-blocks")]
pub use style_blocks::CheckedStyleBlocks;
#[cfg(feature = "independent-template-block")]
pub use template::CheckedTemplateBlock;
