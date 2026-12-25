//! Script-only code-action reads from the same canonical Vue setup owner.
use super::{CodeActionService, IdeContext};
use tower_lsp::lsp_types::{CodeActionOrCommand, Range};
use vize_ir_l1::container::vue::ScriptRole;
use vize_ir_l1_to_l2::native_file::NativeSfcObservation;
use vize_ir_l2::{
    file::{DeclarationKind, Namespace, ScopeId},
    query::vue::{
        ReactiveSource, SetupBindingKind, VueBinding, VueDemand, VueL2Ir, VueL2IrProducer,
        VueProgramError, VueQueryError,
    },
};
use vize_shared_lib::Allocator;

/// A requested original setup owner cannot supply this action family.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SetupActionRefusal {
    SourceMismatch,
    NoQuery,
    ScriptShape,
    Declaration,
    Facts(VueQueryError),
    Program(VueProgramError),
}

/// Complete owner-backed answers, or the sealed queries of one immutable cursor.
pub(super) struct SetupActionProducts<'f, 'a> {
    source: SetupActionSource<'f, 'a>,
}

enum SetupActionSource<'f, 'a> {
    Borrowed {
        owner: &'f VueL2Ir<'a>,
        scope: ScopeId,
    },
    Cursor(CursorActionProducts<'a>),
}

/// Names borrow the request buffer; only proven booleans leave the query owner.
struct CursorActionProducts<'a> {
    reactive: [Option<(&'a str, bool)>; 2],
    declared: Option<(&'a str, bool)>,
}

impl<'f, 'a> SetupActionProducts<'f, 'a> {
    fn new(ctx: &IdeContext, owner: &'f VueL2Ir<'a>) -> Result<Self, SetupActionRefusal> {
        let file = owner.l2ir();
        if !core::ptr::eq(file.artifact().source(), ctx.content.as_str()) {
            return Err(SetupActionRefusal::SourceMismatch);
        }
        let descriptor = ctx.descriptor().ok_or(SetupActionRefusal::ScriptShape)?;
        let setup = descriptor
            .script_setup
            .as_ref()
            .filter(|_| descriptor.script.is_none())
            .ok_or(SetupActionRefusal::ScriptShape)?;
        let typescript = match setup.lang.as_deref() {
            None | Some("js") => false,
            Some("ts") => true,
            _ => return Err(SetupActionRefusal::ScriptShape),
        };
        let [unit] = file.units() else {
            return Err(SetupActionRefusal::ScriptShape);
        };
        if unit.span.start as usize != setup.loc.start
            || unit.span.end as usize != setup.loc.end
            || !unit.profile.module
            || unit.profile.jsx
            || unit.profile.typescript != typescript
            || !file.exports().is_empty()
        {
            return Err(SetupActionRefusal::ScriptShape);
        }
        let model = owner.model();
        if !model
            .macro_calls()
            .map_err(SetupActionRefusal::Facts)?
            .is_empty()
        {
            return Err(SetupActionRefusal::ScriptShape);
        }
        // Initial admission is deliberately limited to immutable direct setup
        // names. Reassignable, nested and type-space declarations retain their
        // existing action reader until their original packets are qualified.
        for binding in file.bindings() {
            let declaration = binding
                .declaration()
                .ok_or(SetupActionRefusal::Declaration)?;
            if declaration.unit != unit.id
                || declaration.scope != unit.scope
                || declaration.namespace != Namespace::Value
                || !matches!(
                    declaration.kind,
                    DeclarationKind::Const | DeclarationKind::Import
                )
            {
                return Err(SetupActionRefusal::Declaration);
            }
            let Some(VueBinding::Setup(fact)) = model
                .binding_kind(binding)
                .map_err(SetupActionRefusal::Facts)?
            else {
                return Err(SetupActionRefusal::Declaration);
            };
            // Legacy reactivity recognizes local aliases and some non-Vue
            // callee spellings. An unclassified const initializer cannot
            // certify the same name-based action answer.
            if declaration.kind == DeclarationKind::Const
                && fact.kind == SetupBindingKind::SetupMaybeRef
            {
                return Err(SetupActionRefusal::Declaration);
            }
        }
        Ok(Self {
            source: SetupActionSource::Borrowed {
                owner,
                scope: unit.scope,
            },
        })
    }

    pub(super) fn declares(&self, name: &str) -> Option<bool> {
        match &self.source {
            SetupActionSource::Borrowed { owner, scope } => Some(
                owner
                    .l2ir()
                    .lookup(*scope, name, Namespace::Value)
                    .is_some(),
            ),
            SetupActionSource::Cursor(cursor) => cursor
                .declared
                .filter(|(selected, _)| *selected == name)
                .map(|(_, answer)| answer),
        }
    }

    pub(super) fn is_reactive_ref(&self, name: &str) -> Option<bool> {
        let (owner, scope) = match &self.source {
            SetupActionSource::Borrowed { owner, scope } => (owner, *scope),
            SetupActionSource::Cursor(cursor) => {
                return cursor
                    .reactive
                    .iter()
                    .flatten()
                    .find(|(selected, _)| *selected == name)
                    .map(|(_, answer)| *answer);
            }
        };
        let Some(binding) = owner.l2ir().lookup(scope, name, Namespace::Value) else {
            return Some(false);
        };
        Some(
            matches!(owner.model().binding_kind(binding), Ok(Some(VueBinding::Setup(binding)))
            if matches!(binding.source, Some(ReactiveSource::Ref | ReactiveSource::ShallowRef
                | ReactiveSource::ToRef | ReactiveSource::Computed
                | ReactiveSource::CustomRef | ReactiveSource::TemplateRef))),
        )
    }

    fn cursor<'c>(&self, names: [Option<&'c str>; 2]) -> CursorActionProducts<'c> {
        let reactive = names.map(|name| {
            name.and_then(|name| self.is_reactive_ref(name).map(|answer| (name, answer)))
        });
        let declared = names
            .first()
            .copied()
            .flatten()
            .and_then(|name| self.declares(name).map(|answer| (name, answer)));
        CursorActionProducts { reactive, declared }
    }

    fn from_cursor(cursor: CursorActionProducts<'a>) -> Self {
        Self {
            source: SetupActionSource::Cursor(cursor),
        }
    }
}

impl CodeActionService {
    /// Reuse the actual Programs retained by native SFC observation for this
    /// script-only query. A native File refusal remains a refusal: the separate
    /// canonical setup query certifies only the action facts it consumes. A
    /// cursor with no script-name request returns `NoQuery` for the ordinary entry.
    pub fn code_actions_with_native_setup(
        ctx: &IdeContext,
        range: Range,
        original: &NativeSfcObservation<'_>,
    ) -> Result<Vec<CodeActionOrCommand>, SetupActionRefusal> {
        if !core::ptr::eq(original.l1ir().source(), ctx.content.as_str()) {
            return Err(SetupActionRefusal::SourceMismatch);
        }
        let descriptor = original
            .l1ir()
            .admitted()
            .map_err(|_| SetupActionRefusal::ScriptShape)?;
        if descriptor.ordinary().is_some() || descriptor.setup().is_none() {
            return Err(SetupActionRefusal::ScriptShape);
        }
        let names = super::ref_value::requested_ref_names(ctx);
        if names.iter().all(Option::is_none) {
            return Err(SetupActionRefusal::NoQuery);
        }
        let setup = original
            .scripts()
            .iter()
            .find(|script| script.role() == ScriptRole::Setup)
            .and_then(|script| script.syntax())
            .and_then(|syntax| syntax.admitted_program());
        let selected = {
            let arena = Allocator::default();
            let file = VueL2IrProducer::scripts(
                &arena,
                descriptor,
                None,
                setup,
                VueDemand {
                    setup: true,
                    ordinary: None,
                },
            )
            .map_err(SetupActionRefusal::Program)?
            .finish()
            .map_err(|_| SetupActionRefusal::Facts(VueQueryError::IncompleteFile))?;
            SetupActionProducts::new(ctx, &file)?.cursor(names)
        };
        // Release query storage before unrelated lint and action renderers reach
        // their own peak. Formation and cleanup remain inside the native request.
        let products = SetupActionProducts::from_cursor(selected);
        Ok(Self::collect_actions(
            ctx,
            range,
            &[],
            #[cfg(feature = "native")]
            None,
            Some(&products),
        ))
    }

    /// Read the existing complete action packets with one original setup fact
    /// owner. A refusal leaves the ordinary entry available to the caller. This
    /// admits no template, runtime export, native File or default LSP path.
    /// `NoQuery` requests no fact family and keeps the ordinary entry available.
    pub fn code_actions_with_setup_products(
        ctx: &IdeContext,
        range: Range,
        owner: &VueL2Ir<'_>,
    ) -> Result<Vec<CodeActionOrCommand>, SetupActionRefusal> {
        if !core::ptr::eq(owner.l2ir().artifact().source(), ctx.content.as_str()) {
            return Err(SetupActionRefusal::SourceMismatch);
        }
        if super::ref_value::requested_ref_names(ctx)
            .iter()
            .all(Option::is_none)
        {
            return Err(SetupActionRefusal::NoQuery);
        }
        let products = SetupActionProducts::new(ctx, owner)?;
        Ok(Self::collect_actions(
            ctx,
            range,
            &[],
            #[cfg(feature = "native")]
            None,
            Some(&products),
        ))
    }
}

#[cfg(test)]
mod tests;
