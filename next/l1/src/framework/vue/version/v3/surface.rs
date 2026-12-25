//! Native Vue component surface construction from the generic lexer.

use vize_shared_lib::{Allocator, Span, Vec};

use crate::markup::htmlish::event::Recorder;
use crate::markup::htmlish::parse::{
    SurfaceError, SurfaceParseOptions, construct_component_diagnostics, construct_with_tag_facts,
};
use crate::markup::htmlish::surface::{SurfaceTree, TagKindInfo};
use crate::markup::{Component, DirectiveNameError, LexOptions, Lexer};

use super::{DirectiveKind, VueDirectives, is_component_tag};
use crate::framework::vue::directive::DirectiveSyntax;
use crate::framework::vue::surface::{HeaderPolicy, LexicalScope, SurfacePolicy, sink::VueSink};

struct Vue3Policy<const TAG_FACTS: bool, const DIAGNOSTIC_FACTS: bool = false>;

impl<const TAG_FACTS: bool, const DIAGNOSTIC_FACTS: bool> SurfacePolicy
    for Vue3Policy<TAG_FACTS, DIAGNOSTIC_FACTS>
{
    type Boundary = DirectiveAdmission;
    const RECORD_TAG_FACTS: bool = TAG_FACTS;
    const RECORD_DIAGNOSTIC_FACTS: bool = DIAGNOSTIC_FACTS;
    const LEXICAL_SCOPE: LexicalScope = LexicalScope::Authored;

    fn pre(raw: &str, offset: u32, source: &str) -> Result<bool, Self::Boundary> {
        VueDirectives
            .decompose(raw, offset)
            .map(|head| {
                head.is_some_and(|head| DirectiveKind::of(&head, source) == DirectiveKind::Pre)
            })
            .map_err(|error| DirectiveAdmission {
                span: Span::new(offset, offset.saturating_add(raw.len() as u32)),
                error,
            })
    }

    fn header_facts(raw: &str, offset: u32, source: &str) -> Result<HeaderPolicy, Self::Boundary> {
        VueDirectives
            .decompose(raw, offset)
            .map(|head| {
                let Some(head) = head else {
                    return HeaderPolicy::default();
                };
                let kind = DirectiveKind::of(&head, source);
                HeaderPolicy {
                    pre: kind == DirectiveKind::Pre,
                    structural_template: matches!(
                        kind,
                        DirectiveKind::If
                            | DirectiveKind::ElseIf
                            | DirectiveKind::Else
                            | DirectiveKind::For
                            | DirectiveKind::Slot
                    ),
                }
            })
            .map_err(|error| DirectiveAdmission {
                span: Span::new(offset, offset.saturating_add(raw.len() as u32)),
                error,
            })
    }

    fn tag_facts(
        tag: &str,
        structural_template: bool,
        verbatim: bool,
        exact_pre: bool,
        inherited: bool,
    ) -> Option<TagKindInfo> {
        // Lexical pre heads may accept modifiers/arguments that default lint
        // freezing does not. Preserve the mode and refuse that semantic gap.
        Some(if verbatim && !exact_pre {
            if DIAGNOSTIC_FACTS {
                if tag == "slot" {
                    TagKindInfo::DiagnosticAmbiguousSlot
                } else if tag == "template" && structural_template {
                    TagKindInfo::DiagnosticAmbiguousTemplate
                } else if is_component_tag(tag, !verbatim) {
                    TagKindInfo::DiagnosticAmbiguousComponent
                } else {
                    TagKindInfo::DiagnosticAmbiguousElement
                }
            } else {
                TagKindInfo::AmbiguousVerbatim
            }
        } else if inherited && tag == "template" {
            // The registered facade may expose a synthetic L2 Template carrier
            // here. Its category cannot be proved by a literal original header.
            TagKindInfo::InheritedTemplate
        } else if tag == "slot" {
            TagKindInfo::Slot
        } else if tag == "template" && structural_template {
            TagKindInfo::Template
        } else if is_component_tag(tag, !verbatim) {
            TagKindInfo::Component
        } else {
            TagKindInfo::Element
        })
    }
}

/// A recovered directive head outside the native syntax provider's admission.
/// Its attribute and all remaining authored bytes are retained in the tree.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DirectiveAdmission {
    pub span: Span,
    pub error: DirectiveNameError,
}

/// Construction retains recoveries and reports unsupported dialect syntax
/// separately. A nonempty `unsupported` list is not a native completion proof.
#[derive(Debug)]
pub struct ComponentParse<'a> {
    pub tree: SurfaceTree<'a>,
    pub authored: Option<SurfaceTree<'a>>,
    pub errors: Vec<'a, SurfaceError>,
    pub unsupported: Vec<'a, DirectiveAdmission>,
}

/// The surface cannot address a source larger than the `u32` coordinate space.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ComponentSourceError {
    SourceTooLarge,
}

/// Construct a lossless Vue component surface directly from [`Lexer`].
///
/// This entry point uses the existing surface recovery rules, `{{`/`}}`
/// delimiters and no raw-HTML interpolation. It preserves authored entities
/// without decoding the tree's source slices. Malformed input retains typed
/// holes and recoverable diagnostics, with byte-exact rendering.
///
/// Parsed full-name `v-pre` scopes suppress interpolation and directive
/// callbacks, including modifiers and recoverable argument heads. Attributes
/// retain their authored spelling, including the `v-pre` control attribute.
/// Unsupported heads retain a tree plus typed admission facts. Document-profile
/// rules, custom delimiters, typed directive/embed dispatch and other dialect
/// switches are unfinished.
/// Compiler products retain their current parse routes until their gates pass.
pub fn parse_component<'a>(
    allocator: &'a Allocator,
    source: &'a str,
) -> Result<ComponentParse<'a>, ComponentSourceError> {
    parse_component_with_options(allocator, source, SurfaceParseOptions::default())
}

/// [`parse_component`] with the existing in-tag-comment surface switch.
/// The narrow options cannot enable unsupported delimiter or profile modes.
pub fn parse_component_with_options<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    options: SurfaceParseOptions,
) -> Result<ComponentParse<'a>, ComponentSourceError> {
    projection::<false>(allocator, source, options, false)
}

/// Parse once and retain an authored projection when the construction repairs
/// the tree. A Vue 3 component template is built as written, so the projection
/// is always `None`; the pair keeps the shape the Vue 1/2 surfaces share.
pub fn parse_component_with_authored<'a>(
    allocator: &'a Allocator,
    source: &'a str,
) -> Result<ComponentParse<'a>, ComponentSourceError> {
    projection::<false>(allocator, source, SurfaceParseOptions::default(), true)
}

/// Private genuine selected-owner construction; no caller can supply facts.
pub(crate) fn parse_component_with_tag_facts<'a>(
    allocator: &'a Allocator,
    source: &'a str,
) -> Result<ComponentParse<'a>, ComponentSourceError> {
    projection::<true>(allocator, source, SurfaceParseOptions::default(), false)
}

/// Genuine full-diagnostic owner: one Vue lexical pass, one authored tree.
pub(crate) fn parse_component_with_diagnostics<'a>(
    allocator: &'a Allocator,
    source: &'a str,
) -> Result<(ComponentParse<'a>, Vec<'a, SurfaceError>), ComponentSourceError> {
    if u32::try_from(source.len()).is_err() {
        return Err(ComponentSourceError::SourceTooLarge);
    }
    let mut unsupported = Vec::new_in(&allocator);
    let (tree, errors, full_errors) =
        construct_component_diagnostics(allocator, source, |events, errors| {
            let recorder = Recorder { events, errors };
            let sink = VueSink::<Vue3Policy<true, true>>::new(
                allocator,
                source,
                recorder,
                &mut unsupported,
            );
            Lexer::<Component, _>::new(source, sink, LexOptions::default()).run();
        });
    Ok((
        ComponentParse {
            tree,
            authored: None,
            errors,
            unsupported,
        },
        full_errors,
    ))
}

fn projection<'a, const TAG_FACTS: bool>(
    allocator: &'a Allocator,
    source: &'a str,
    options: SurfaceParseOptions,
    authored: bool,
) -> Result<ComponentParse<'a>, ComponentSourceError> {
    if u32::try_from(source.len()).is_err() {
        return Err(ComponentSourceError::SourceTooLarge);
    }
    let mut unsupported = Vec::new_in(&allocator);
    let (tree, authored, errors) = construct_with_tag_facts::<false, TAG_FACTS>(
        allocator,
        source,
        authored,
        |events, errors| {
            let recorder = Recorder { events, errors };
            let sink = VueSink::<Vue3Policy<TAG_FACTS>>::new(
                allocator,
                source,
                recorder,
                &mut unsupported,
            );
            Lexer::<Component, _>::new(
                source,
                sink,
                LexOptions {
                    in_tag_comments: options.experimental_in_tag_comments,
                    ..LexOptions::default()
                },
            )
            .run();
        },
    );
    Ok(ComponentParse {
        tree,
        authored,
        errors,
        unsupported,
    })
}
