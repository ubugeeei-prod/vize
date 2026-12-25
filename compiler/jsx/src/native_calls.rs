//! Private compile-only call transport. This is current-data correlation,
//! not a source, syntax-completeness, or native-admission certificate.

mod root_frame;
pub(crate) use root_frame::{RootCompatibility, RootFrame, RootKey};

use crate::diagnostics::JsxDiagnostic;
use crate::l2::{JsxL2Root, L2Refusal};
use crate::syntax::{PlainRoots, RootProjection};
use crate::{LoweredRoot, Lowerer};
use vize_ast::{ElementNode, RootNode};
use vize_atelier_core::codegen::{AuthoredElementCalls, CallEnvelopeError};
use vize_ir_l1_to_l2::framework::vue::jsx::{JsxComponent, JsxRoot};
use vize_shared_lib::{Allocator, Span};

pub(crate) type NativeLowerOutput<'a> = crate::source::LowerParts<'a, NativeRoots>;

/// The root vector keeps exactly the public ordinary root's element layout.
#[repr(transparent)]
pub(crate) struct NativeRoot<'a>(LoweredRoot<'a>);

impl<'a> NativeRoot<'a> {
    pub(crate) fn lowered(&self) -> &LoweredRoot<'a> {
        &self.0
    }

    pub(crate) fn into_lowered(self) -> LoweredRoot<'a> {
        self.0
    }
}

const _: () = assert!(size_of::<NativeRoot<'_>>() == size_of::<LoweredRoot<'_>>());

#[derive(Debug)]
pub(crate) enum NativeCallsError {
    Envelope(CallEnvelopeError),
    AlreadyTaken(usize),
    UnconsumedRoot(usize),
    UnsealedRoot,
}

impl std::fmt::Display for NativeCallsError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Envelope(error) => std::fmt::Display::fmt(error, formatter),
            Self::AlreadyTaken(root) => write!(
                formatter,
                "call envelopes for root {root} were already consumed"
            ),
            Self::UnconsumedRoot(root) => write!(
                formatter,
                "call envelopes for root {root} were not consumed"
            ),
            Self::UnsealedRoot => {
                formatter.write_str("call envelopes were not assigned to their actual root")
            }
        }
    }
}

impl std::error::Error for NativeCallsError {}

type CheckedCalls<'a> = Result<AuthoredElementCalls<'a>, CallEnvelopeError>;

struct RootCalls<'a> {
    ordinal: usize,
    calls: Option<CheckedCalls<'a>>,
}

struct Store<'a> {
    pending: Option<CheckedCalls<'a>>,
    roots: std::vec::Vec<RootCalls<'a>>,
}

/// Nothing allocates until the actual retained body attachment is minted.
#[derive(Default)]
pub(crate) struct CallEnvelopes<'a>(Option<std::boxed::Box<Store<'a>>>);

impl<'a> CallEnvelopes<'a> {
    pub(crate) fn attach(&mut self, source: &'a str, body: &ElementNode<'_>, call: Span) {
        let store = self.0.get_or_insert_with(|| {
            std::boxed::Box::new(Store {
                pending: None,
                roots: std::vec::Vec::new(),
            })
        });
        let pending = store
            .pending
            .get_or_insert_with(|| Ok(AuthoredElementCalls::new(source)));
        if let Ok(calls) = pending
            && let Err(error) = calls.attach(body, call)
        {
            // Preserve the typed invariant error for this exact root. Never
            // discard it and emit the now-lowered body without its call.
            *pending = Err(error);
        }
    }

    pub(crate) fn has_pending(&self) -> bool {
        self.0.as_ref().is_some_and(|store| store.pending.is_some())
    }

    pub(crate) fn finish_root(&mut self, ordinal: usize) {
        if let Some(store) = &mut self.0
            && let Some(calls) = store.pending.take()
        {
            store.roots.push(RootCalls {
                ordinal,
                calls: Some(calls),
            });
        }
    }

    pub(crate) fn take_root(
        &mut self,
        ordinal: usize,
    ) -> Result<Option<AuthoredElementCalls<'a>>, NativeCallsError> {
        let Some(store) = &mut self.0 else {
            return Ok(None);
        };
        if store.pending.is_some() {
            return Err(NativeCallsError::UnsealedRoot);
        }
        let Ok(index) = store
            .roots
            .binary_search_by_key(&ordinal, |root| root.ordinal)
        else {
            return Ok(None);
        };
        let Some(root) = store.roots.get_mut(index) else {
            return Err(NativeCallsError::UnsealedRoot);
        };
        root.calls
            .take()
            .ok_or(NativeCallsError::AlreadyTaken(ordinal))?
            .map(Some)
            .map_err(NativeCallsError::Envelope)
    }

    pub(crate) fn ensure_consumed(&self) -> Result<(), NativeCallsError> {
        if let Some(store) = &self.0 {
            if store.pending.is_some() {
                return Err(NativeCallsError::UnsealedRoot);
            }
            if let Some(root) = store.roots.iter().find(|root| root.calls.is_some()) {
                return Err(NativeCallsError::UnconsumedRoot(root.ordinal));
            }
        }
        Ok(())
    }
}

pub(crate) struct NativeRoots;

impl<'a> RootProjection<'a> for NativeRoots {
    type Facts = ();
    type Root = NativeRoot<'a>;
    type Payload = CallEnvelopes<'a>;

    fn configure<'m>(lowerer: &mut Lowerer<'a, 'm, '_>, frame: &'m dyn RootCompatibility) {
        lowerer.enable_call_envelopes(frame);
    }

    fn root_started(lowerer: &mut Lowerer<'a, '_, '_>, root: JsxRoot<'_, '_>) {
        // Components, templates and fragments are already outside this slice.
        // Do not build a whole-module index merely to rediscover that fact.
        lowerer.set_call_root(
            crate::lower::root_profile_tag_is_supported(root).then(|| RootKey::of(root)),
        );
    }

    fn root_finished(lowerer: &mut Lowerer<'a, '_, '_>, ordinal: usize) {
        lowerer.finish_call_root(ordinal);
    }

    fn finish(
        lowerer: Lowerer<'a, '_, '_>,
    ) -> (
        std::vec::Vec<JsxDiagnostic>,
        std::vec::Vec<(u32, u32)>,
        Self::Payload,
    ) {
        lowerer.into_compile_parts()
    }

    fn lower(
        lowerer: &Lowerer<'a, '_, '_>,
        component: JsxComponent<'a>,
        oxc_root: JsxRoot<'_, '_>,
        root: &RootNode<'a>,
    ) -> (Result<JsxL2Root<'a>, L2Refusal>, ()) {
        if lowerer.has_pending_call_envelopes() {
            // Both shared-native lowering and Relief projection would erase
            // the out-of-band call; neither may admit this body by itself.
            return (Err(L2Refusal::CompoundExpression), ());
        }
        PlainRoots::lower(lowerer, component, oxc_root, root)
    }

    fn project(
        allocator: &'a Allocator,
        source: &'a str,
        root: &RootNode<'a>,
    ) -> (Result<JsxL2Root<'a>, L2Refusal>, ()) {
        PlainRoots::project(allocator, source, root)
    }

    fn seal(root: LoweredRoot<'a>, _source: &'a str, _facts: ()) -> NativeRoot<'a> {
        NativeRoot(root)
    }
}
