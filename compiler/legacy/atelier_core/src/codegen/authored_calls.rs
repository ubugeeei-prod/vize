//! Additive, contextual emission of authored calls around ordinary native VNodes.
//!
//! The body remains in the complete root transform and uses its actual parent
//! context. Address keys correlate current arena boxes; they are never
//! dereferenced and certify neither original source nor native admission.

use std::fmt;

use crate::{ElementNode, ElementType, RootNode, options::CodegenOptions};
use vize_shared_lib::{FxHashMap, Span};

use super::{CodegenContext, CodegenResult, emit::generate_with_context};

/// A checked current-data envelope or its once-only emission was invalid.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CallEnvelopeError {
    kind: ErrorKind,
    span: Span,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ErrorKind {
    InvalidGeometry,
    NonNativeBody,
    DuplicateAttachment,
    ChangedBody,
    RepeatedEmission,
    MissingEmission,
    UnsupportedCacheProfile,
}

impl fmt::Display for CallEnvelopeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "invalid authored element call {:?} at {:?}",
            self.kind, self.span
        )
    }
}

impl std::error::Error for CallEnvelopeError {}

#[derive(Debug)]
struct Call {
    ordinal: usize,
    body: Span,
    call: Span,
    emitted: bool,
}

/// Original source and envelopes attached to actual, already-lowered native
/// element boxes. This is an emission input, not an original-owner certificate.
///
/// Move the box, not its pointee, after attaching. Keep the complete root's
/// ordinary transform, with hoisting and caches disabled for these calls. The
/// additive generator checks current identity/span and consumes every envelope
/// exactly once. Existing generators do not consume this input.
#[derive(Debug)]
pub struct AuthoredElementCalls<'src> {
    source: &'src str,
    calls: Option<FxHashMap<usize, Call>>,
    error: Option<CallEnvelopeError>,
}

impl<'src> AuthoredElementCalls<'src> {
    /// Start without allocating an envelope ledger.
    pub fn new(source: &'src str) -> Self {
        Self {
            source,
            calls: None,
            error: None,
        }
    }

    /// Whether there are neither pending envelopes nor a retained error.
    pub fn is_empty(&self) -> bool {
        self.error.is_none() && self.calls.as_ref().is_none_or(FxHashMap::is_empty)
    }

    /// Attach at the actual allocated native element before moving its box.
    /// Spans must be nonempty UTF-8 ranges and the call must contain the body.
    /// A failed attachment is retained, so carrying this input to generation
    /// cannot silently turn an invariant failure into a positive result.
    pub fn attach(&mut self, body: &ElementNode<'_>, call: Span) -> Result<(), CallEnvelopeError> {
        let result = self.attach_current(body, call);
        if let Err(error) = result {
            self.error.get_or_insert(error);
        }
        result
    }

    fn attach_current(
        &mut self,
        body: &ElementNode<'_>,
        call: Span,
    ) -> Result<(), CallEnvelopeError> {
        let span = body.loc.span;
        let kind = if body.tag_type != ElementType::Element {
            Some(ErrorKind::NonNativeBody)
        } else if call.start > span.start
            || span.end > call.end
            || call.start >= call.end
            || span.start >= span.end
            || self
                .source
                .get(call.start as usize..call.end as usize)
                .is_none()
            || self
                .source
                .get(span.start as usize..span.end as usize)
                .is_none()
        {
            Some(ErrorKind::InvalidGeometry)
        } else if self
            .calls
            .as_ref()
            .is_some_and(|calls| calls.contains_key(&address(body)))
        {
            Some(ErrorKind::DuplicateAttachment)
        } else {
            None
        };
        if let Some(kind) = kind {
            return Err(CallEnvelopeError { kind, span });
        }
        let calls = self.calls.get_or_insert_with(FxHashMap::default);
        let ordinal = calls.len();
        calls.insert(
            address(body),
            Call {
                ordinal,
                body: span,
                call,
                emitted: false,
            },
        );
        Ok(())
    }
}

pub(super) struct CallState {
    calls: FxHashMap<usize, Call>,
    error: Option<CallEnvelopeError>,
    /// Actual verbatim emissions, retained only by mapped contextual calls.
    gaps: Option<Vec<(Span, Span)>>,
}

fn address(body: &ElementNode<'_>) -> usize {
    std::ptr::from_ref(body).addr()
}

/// Generate one complete root, retaining the caller's vnode-factory,
/// `mergeProps`, JSX child-value and source-map policies. Unlike the existing
/// entries, this consumes contextual native-element call envelopes and returns
/// an error when an attachment is invalid, changed, missing or emitted twice.
/// The sole source basis is the source held by `calls`. This native-element
/// entry requires `inline` and handler caching disabled and an unhoisted root;
/// these preconditions do not change the existing generators.
#[doc(hidden)]
pub fn generate_with_authored_element_calls(
    root: &RootNode<'_>,
    options: CodegenOptions,
    vnode_factory: Option<&str>,
    merge_props: bool,
    untracked_children: bool,
    calls: AuthoredElementCalls<'_>,
) -> Result<CodegenResult, CallEnvelopeError> {
    if let Some(error) = calls.error {
        return Err(error);
    }
    if options.inline || options.cache_handlers || !root.hoists.is_empty() {
        return Err(CallEnvelopeError {
            kind: ErrorKind::UnsupportedCacheProfile,
            span: root.loc.span,
        });
    }
    let mut ctx = CodegenContext::new_with_vnode_factory_merge_props_and_experimentals(
        options,
        vnode_factory,
        merge_props,
        Default::default(),
        false,
    );
    ctx.untracked_children = untracked_children;
    ctx.jsx_class = true;
    ctx.source = calls.source.into();
    if let Some(calls) = calls.calls {
        ctx.authored_calls = Some(Box::new(CallState {
            calls,
            error: None,
            gaps: None,
        }));
    }
    let (preamble, map, _) = generate_with_context(root, &mut ctx, calls.source);
    ctx.finish_authored_calls()?;
    Ok(CodegenResult {
        code: ctx.into_code(),
        preamble,
        map,
    })
}

impl CodegenContext {
    /// Logical expression-child role is stable even after its emission.
    pub(in crate::codegen) fn is_authored_call(&self, body: &ElementNode<'_>) -> bool {
        self.authored_calls
            .as_ref()
            .is_some_and(|state| state.calls.contains_key(&address(body)))
    }

    pub(in crate::codegen) fn begin_authored_call(
        &mut self,
        body: &ElementNode<'_>,
    ) -> Result<Option<(Span, Span)>, CallEnvelopeError> {
        let Some(state) = self.authored_calls.as_mut() else {
            return Ok(None);
        };
        let Some(entry) = state.calls.get_mut(&address(body)) else {
            return Ok(None);
        };
        let kind = if entry.body != body.loc.span || body.tag_type != ElementType::Element {
            Some(ErrorKind::ChangedBody)
        } else if entry.emitted {
            Some(ErrorKind::RepeatedEmission)
        } else {
            None
        };
        if let Some(kind) = kind {
            let error = CallEnvelopeError {
                kind,
                span: entry.body,
            };
            state.error.get_or_insert(error);
            return Err(error);
        }
        entry.emitted = true;
        Ok(Some((
            Span::new(entry.call.start, entry.body.start),
            Span::new(entry.body.end, entry.call.end),
        )))
    }

    pub(in crate::codegen) fn push_authored_call_span(&mut self, span: Span) {
        // Geometry was checked against this same immutable source on attach.
        // Borrow disjoint context fields; do not copy each callback's source.
        if let Some(text) = self
            .source
            .as_str()
            .get(span.start as usize..span.end as usize)
        {
            let start = self.out.len();
            self.out.push_linked(text, span);
            if self.out.is_recording()
                && !text.is_empty()
                && let Some(state) = &mut self.authored_calls
            {
                match (u32::try_from(start), u32::try_from(self.out.len())) {
                    (Ok(start), Ok(end)) => state
                        .gaps
                        .get_or_insert_with(Vec::new)
                        .push((Span::new(start, end), span)),
                    _ => {
                        state.error.get_or_insert(CallEnvelopeError {
                            kind: ErrorKind::InvalidGeometry,
                            span,
                        });
                    }
                }
            }
        } else if let Some(state) = &mut self.authored_calls {
            state.error.get_or_insert(CallEnvelopeError {
                kind: ErrorKind::InvalidGeometry,
                span,
            });
        }
    }

    /// Keep ordinary maps byte-for-byte; only genuine mapped call gaps get
    /// verbatim points. No gap ledger or character walk on the unmapped path.
    pub(in crate::codegen) fn source_map_with_authored_calls(
        &mut self,
        source: &str,
    ) -> Option<vize_shared_lib::String> {
        if !self.out.is_recording() {
            return None;
        }
        let Some(gaps) = self
            .authored_calls
            .as_ref()
            .and_then(|state| state.gaps.as_deref())
        else {
            return self.source_map(self.options.filename.as_str(), source);
        };
        match super::document::recorded_map_with_verbatim_gaps(
            &self.out,
            self.options.filename.as_str(),
            source,
            gaps,
        ) {
            Ok(map) => Some(map),
            Err(span) => {
                if let Some(state) = &mut self.authored_calls {
                    state.error.get_or_insert(CallEnvelopeError {
                        kind: ErrorKind::InvalidGeometry,
                        span,
                    });
                }
                None
            }
        }
    }

    fn finish_authored_calls(&self) -> Result<(), CallEnvelopeError> {
        let Some(state) = &self.authored_calls else {
            return Ok(());
        };
        if let Some(error) = state.error {
            return Err(error);
        }
        if let Some(entry) = state
            .calls
            .values()
            .filter(|entry| !entry.emitted)
            .min_by_key(|entry| entry.ordinal)
        {
            return Err(CallEnvelopeError {
                kind: ErrorKind::MissingEmission,
                span: entry.body,
            });
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests;
