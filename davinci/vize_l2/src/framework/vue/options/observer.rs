//! Program event authority and transactional statement observation.

use super::{OptionsCheckpoint, OptionsObserver};
use crate::file::{ScopeId, ScriptUnit};
use crate::lang::js::{CallEvent, DeclaredEvent, L2IrObserver, StatementEvent};
use crate::resolution::ResolutionErrorKind;

#[derive(Debug, Clone, Copy)]
pub(super) struct Program {
    pub(super) scope: ScopeId,
    pub(super) base: u32,
    pub(super) statements: usize,
}

impl<'a> L2IrObserver<'a> for OptionsObserver<'a> {
    type Checkpoint = OptionsCheckpoint;

    fn unit(&mut self, unit: &ScriptUnit) {
        if self.program.is_some() {
            self.second_program = true;
            return;
        }
        self.program = Some(Program {
            scope: unit.scope,
            base: unit.span.start,
            statements: unit.origin.length,
        });
    }

    fn statement(&mut self, event: StatementEvent<'_, 'a>) {
        self.statement_observed::<false>(event);
    }

    fn declared(&mut self, _: DeclaredEvent<'_, 'a>) {}

    fn checkpoint(&self) -> OptionsCheckpoint {
        OptionsCheckpoint {
            observed: self.observed,
            reads: self.reads.len(),
        }
    }

    fn call(&mut self, _: CallEvent<'_, 'a>) -> Result<(), ResolutionErrorKind> {
        Ok(())
    }

    /// A rolled-back statement no longer counts as observed.
    fn rollback(&mut self, checkpoint: OptionsCheckpoint) {
        self.observed = checkpoint.observed;
        self.reads.truncate(checkpoint.reads);
    }
}
