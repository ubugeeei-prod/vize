//! Instance-access permissions coupled to one completed Options observation.

use super::read::{Declarator, Entry, ObjectId, Reads, Target, Value};
use super::{
    ComponentOptions, Group, OptionMemberKind, OptionsAnalysis, OptionsAnalysisIncomplete,
    OptionsCheckpoint, OptionsObserver,
};
use super::{Resolver, lookup};
use crate::file::ScriptUnit;
use crate::lang::js::{CallEvent, DeclaredEvent, L2IrObserver, StatementEvent};
use crate::resolution::ResolutionErrorKind;

/// Compiler projection and group-resolution uncertainty coupled to one completed Program.
/// Native declaration inventory remains available through `OptionsObserver`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OptionsBindingAnalysis {
    pub(super) analysis: OptionsAnalysis,
    pub(super) uncertainty: ReturnResolutionUncertainty,
}

impl OptionsBindingAnalysis {
    /// The observed component after excluding owner/group contributions whose
    /// selected runtime return is unproven. Native declaration APIs are unchanged.
    #[must_use]
    pub fn component(&self) -> Option<&ComponentOptions> {
        self.analysis.component()
    }

    /// Whether this access respects the unresolved higher-priority option groups.
    #[must_use]
    pub fn permits_binding(&self, kind: OptionMemberKind) -> bool {
        match self.uncertainty {
            ReturnResolutionUncertainty::None => true,
            ReturnResolutionUncertainty::Props => matches!(
                kind,
                OptionMemberKind::Prop
                    | OptionMemberKind::Data
                    | OptionMemberKind::AsyncData
                    | OptionMemberKind::Setup
            ),
            ReturnResolutionUncertainty::Data => matches!(
                kind,
                OptionMemberKind::Data | OptionMemberKind::AsyncData | OptionMemberKind::Setup
            ),
            ReturnResolutionUncertainty::Setup => kind == OptionMemberKind::Setup,
        }
    }
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(super) enum ReturnResolutionUncertainty {
    #[default]
    None,
    Props,
    Data,
    Setup,
}

impl ReturnResolutionUncertainty {
    pub(super) fn include(&mut self, group: Group) {
        match group {
            Group::Setup => *self = Self::Setup,
            Group::Props if *self == Self::None => *self = Self::Props,
            Group::Data | Group::AsyncData if matches!(*self, Self::None | Self::Props) => {
                *self = Self::Data
            }
            _ => {}
        }
    }
}

/// Opt-in instance-binding observation. Its private state cannot escape through
/// the native observer's finish path, which does not collect completeness.
#[derive(Debug, Default)]
#[repr(transparent)]
pub struct OptionsBindingObserver<'a>(OptionsObserver<'a>);

impl<'a> OptionsBindingObserver<'a> {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn finish(self) -> Result<OptionsBindingAnalysis, OptionsAnalysisIncomplete> {
        self.0.finish_projection::<true>()
    }
}

impl<'a> L2IrObserver<'a> for OptionsBindingObserver<'a> {
    type Checkpoint = OptionsCheckpoint;

    fn unit(&mut self, unit: &ScriptUnit) {
        self.0.unit(unit);
    }

    fn statement(&mut self, event: StatementEvent<'_, 'a>) {
        self.0.statement_observed::<true>(event);
    }

    fn declared(&mut self, event: DeclaredEvent<'_, 'a>) {
        self.0.declared(event);
    }

    fn checkpoint(&self) -> OptionsCheckpoint {
        self.0.checkpoint()
    }

    fn call(&mut self, event: CallEvent<'_, 'a>) -> Result<(), ResolutionErrorKind> {
        self.0.call(event)
    }

    fn rollback(&mut self, checkpoint: OptionsCheckpoint) {
        self.0.rollback(checkpoint);
    }
}

#[derive(Clone, Copy)]
pub(super) struct BindingKeys<'a> {
    pub(super) entries: &'a [Entry],
    pub(super) complete: bool,
    pub(super) selected: bool,
}

impl<'r, 'a> Resolver<'r, 'a> {
    pub(super) fn binding_value(&self, value: &'r Value<'a>) -> Option<BindingKeys<'r>> {
        match value {
            Value::Keys(entries) => Some(BindingKeys {
                entries,
                complete: true,
                selected: true,
            }),
            Value::Binding(name) => self.binding_keys(Target::Binding(name)),
            Value::Returned(candidates) => {
                let mut selected = true;
                for &candidate in candidates {
                    if let Some(mut read) = self.binding_keys(candidate) {
                        read.selected = selected;
                        return Some(read);
                    }
                    selected = false;
                }
                None
            }
            Value::Targets(_) | Value::Unread => None,
        }
    }

    fn binding_keys(&self, target: Target<'a>) -> Option<BindingKeys<'r>> {
        let id = match target {
            Target::Object(index) => index,
            Target::Binding(name) => lookup(&self.objects, name)?,
        };
        let reads: &'r Reads<'a> = self.reads;
        let object = reads.objects.get(id.index::<true>())?;
        Some(BindingKeys {
            entries: object.keys.as_slice(),
            complete: !id.unobserved_keys(),
            selected: true,
        })
    }
}

/// Keep the original observation slot, but do not treat a name with conflicting
/// component declarations as proof of the runtime object captured by an alias.
pub(super) fn taint_component<'a>(
    names: &mut [(&'a str, ObjectId)],
    declarator: &Declarator<'a>,
) -> bool {
    let resolved = match declarator.options {
        Some(Target::Object(id)) => Some(id),
        Some(Target::Binding(name)) => lookup(names, name),
        None => None,
    };
    let Some((_, saved)) = names.iter_mut().find(|(name, _)| *name == declarator.name) else {
        return false;
    };
    let uncertain = resolved
        .is_none_or(|id| id.index::<true>() != saved.index::<true>() || id.unobserved_keys());
    if uncertain && !saved.unobserved_keys() {
        *saved = saved.with_unobserved_keys();
        true
    } else {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::Group;
    use super::ReturnResolutionUncertainty as Uncertainty;

    #[test]
    fn uncertainty_joins_follow_all_priority_orders() {
        for order in [
            [Group::Props, Group::Data, Group::Setup],
            [Group::Props, Group::Setup, Group::Data],
            [Group::Data, Group::Props, Group::Setup],
            [Group::Data, Group::Setup, Group::Props],
            [Group::Setup, Group::Props, Group::Data],
            [Group::Setup, Group::Data, Group::Props],
        ] {
            let mut state = Uncertainty::None;
            for group in order {
                state.include(group);
            }
            assert_eq!(state, Uncertainty::Setup);
        }
        for order in [
            [Group::Props, Group::Data],
            [Group::Data, Group::Props],
            [Group::Props, Group::AsyncData],
            [Group::AsyncData, Group::Props],
        ] {
            let mut state = Uncertainty::None;
            for group in order {
                state.include(group);
            }
            assert_eq!(state, Uncertainty::Data);
        }
        let mut state = Uncertainty::None;
        state.include(Group::Props);
        state.include(Group::Props);
        assert_eq!(state, Uncertainty::Props);
    }
}
