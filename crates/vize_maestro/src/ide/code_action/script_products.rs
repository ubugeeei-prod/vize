//! Script-only code-action reads from the same canonical Vue setup owner.
use super::{CodeActionService, IdeContext};
use tower_lsp::lsp_types::{CodeActionOrCommand, Range};
use vize_l2::{
    file::{DeclarationKind, Namespace, ScopeId},
    query::vue::{ReactiveSource, SetupBindingKind, VueBinding, VueL2Ir, VueQueryError},
};

/// A requested original setup owner cannot supply this action family.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SetupActionRefusal {
    SourceMismatch,
    ScriptShape,
    Declaration,
    Facts(VueQueryError),
}

/// The canonical owner remains borrowed while both name-based readers run.
pub(super) struct SetupActionProducts<'f, 'a> {
    owner: &'f VueL2Ir<'a>,
    scope: ScopeId,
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
            owner,
            scope: unit.scope,
        })
    }

    pub(super) fn declares(&self, name: &str) -> bool {
        self.owner
            .l2ir()
            .lookup(self.scope, name, Namespace::Value)
            .is_some()
    }

    pub(super) fn is_reactive_ref(&self, name: &str) -> bool {
        let Some(binding) = self.owner.l2ir().lookup(self.scope, name, Namespace::Value) else {
            return false;
        };
        matches!(self.owner.model().binding_kind(binding), Ok(Some(VueBinding::Setup(binding)))
            if matches!(binding.source, Some(ReactiveSource::Ref | ReactiveSource::ShallowRef
                | ReactiveSource::ToRef | ReactiveSource::Computed
                | ReactiveSource::CustomRef | ReactiveSource::TemplateRef)))
    }
}

impl CodeActionService {
    /// Read the existing complete action packets with one original setup fact
    /// owner. A refusal leaves the ordinary entry available to the caller. This
    /// admits no template, runtime export, native File or default LSP path.
    pub fn code_actions_with_setup_products(
        ctx: &IdeContext,
        range: Range,
        owner: &VueL2Ir<'_>,
    ) -> Result<Vec<CodeActionOrCommand>, SetupActionRefusal> {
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
