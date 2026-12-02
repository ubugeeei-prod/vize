//! Immutable retained inputs and independent configuration admission state.

use super::{Arc, ConfigurationObservations, LoadedLspConfig, PathBuf};
use crate::server::state::config::host::ConfigLoadFailureIdentity;

/// Retained input identities are immutable; operation snapshots share their bytes.
#[derive(Eq, PartialEq)]
struct ConfigurationObservationInputs {
    observations: ConfigurationObservations,
    before_inputs: ConfigurationObservations,
    vite_paths: Vec<PathBuf>,
}

#[derive(Clone, Eq, PartialEq)]
pub(in crate::server::state) struct ConfigurationObservation {
    inputs: Arc<ConfigurationObservationInputs>,
    unverified: bool,
    retry_unobservable: bool,
    notified_error: Option<vize_l0::String>,
    notified_identity: Option<ConfigLoadFailureIdentity>,
    pub(in crate::server::state::project_contexts) rejected: bool,
}

impl ConfigurationObservation {
    pub(in crate::server::state) fn initial(
        raw: &LoadedLspConfig,
        loaded: &LoadedLspConfig,
        compiler: ConfigurationObservations,
        accepted: bool,
        before: Option<&ConfigurationObservations>,
        needs_confirmation: bool,
    ) -> Self {
        if !accepted {
            return Self::failed(raw, loaded, &compiler);
        }
        if let Some(before) = before {
            let mut record = Self::checked(raw, loaded, before, &compiler, None);
            record.unverified |= needs_confirmation;
            return record;
        }
        let mut observations = compiler;
        observations.extend(&ConfigurationObservations::capture(
            &loaded.watch_dependencies,
        ));
        Self {
            inputs: Arc::new(ConfigurationObservationInputs {
                observations,
                before_inputs: ConfigurationObservations::default(),
                vite_paths: raw.watch_dependencies.clone(),
            }),
            // Public Vite bundling reports paths after evaluation, not consumed
            // bytes. Confirm these paths once at the next operation boundary.
            unverified: !raw.watch_dependencies.is_empty(),
            retry_unobservable: false,
            notified_error: None,
            notified_identity: None,
            rejected: false,
        }
    }

    pub(in crate::server::state::project_contexts) fn checked(
        raw: &LoadedLspConfig,
        applied: &LoadedLspConfig,
        before: &ConfigurationObservations,
        compiler: &ConfigurationObservations,
        post_read: Option<&mut super::super::config_reload::ConfigurationPostRead>,
    ) -> Self {
        let mut observations = before.clone();
        observations.extend(compiler);
        let phase = vize_canon::corsa_bridge::EditorPreparationPhase::start(
            "configuration_observation_membership",
            raw.watch_dependencies.len(),
        );
        let known = before
            .paths()
            .into_iter()
            .collect::<vize_l0::FxHashSet<_>>();
        let unverified = raw
            .watch_dependencies
            .iter()
            .any(|path| !known.contains(path));
        phase.finish();
        // This post-read observes future repair only. `unverified` explicitly
        // prevents it from being represented as an evaluated-byte receipt.
        observations.extend(&match post_read {
            Some(post_read) => post_read.capture(&applied.watch_dependencies),
            None => ConfigurationObservations::capture(&applied.watch_dependencies),
        });
        Self {
            inputs: Arc::new(ConfigurationObservationInputs {
                observations,
                before_inputs: before.clone(),
                vite_paths: raw.watch_dependencies.clone(),
            }),
            unverified,
            retry_unobservable: false,
            notified_error: None,
            notified_identity: None,
            rejected: false,
        }
    }

    pub(in crate::server::state::project_contexts) fn failed(
        raw: &LoadedLspConfig,
        loaded: &LoadedLspConfig,
        observed: &ConfigurationObservations,
    ) -> Self {
        let needs_confirmation = observed.needs_confirmation();
        let mut paths = observed.paths();
        paths.extend(loaded.watch_dependencies.iter().cloned());
        paths.extend(loaded.project.dependencies.iter().cloned());
        Self {
            // A rejected attempt's end-state is only a suppression/repair
            // baseline. It never supplies compiler options or source authority.
            inputs: Arc::new(ConfigurationObservationInputs {
                observations: ConfigurationObservations::capture(&paths),
                before_inputs: observed.clone(),
                vite_paths: raw.watch_dependencies.clone(),
            }),
            // A rejection caused by changed consumed inputs must confirm the
            // now-stable revision, even when the end-state no longer changes.
            unverified: needs_confirmation,
            retry_unobservable: !raw.watch_dependencies_complete,
            notified_error: None,
            notified_identity: None,
            rejected: true,
        }
    }

    /// Retry eligibility is not evidence that every observed input changed.
    pub(in crate::server::state::project_contexts) fn retry_required(&self) -> bool {
        self.unverified || self.retry_unobservable
    }

    pub(in crate::server::state::project_contexts) fn retry_only_unobservable(&self) -> bool {
        self.retry_unobservable && !self.unverified
    }

    pub(in crate::server::state::project_contexts) fn admits_initial_continuation(&self) -> bool {
        !self.rejected && !self.retry_unobservable
    }

    pub(in crate::server::state::project_contexts) fn changes(&self) -> Vec<PathBuf> {
        self.inputs.observations.changed_paths()
    }

    pub(in crate::server::state::project_contexts) fn input_observations(
        &self,
    ) -> &ConfigurationObservations {
        &self.inputs.observations
    }
    pub(in crate::server::state::project_contexts) fn before_observations(
        &self,
    ) -> ConfigurationObservations {
        self.inputs.before_inputs.clone()
    }
    pub(in crate::server::state::project_contexts) fn needs_confirmation(&self) -> bool {
        self.unverified
    }
    pub(in crate::server::state::project_contexts) fn stable_confirmation(&self) -> bool {
        self.unverified
            && !self.rejected
            && !self.retry_unobservable
            && self.inputs.observations.changed_paths().is_empty()
    }
    pub(in crate::server::state::project_contexts) fn require_confirmation(&mut self) {
        self.unverified = true;
    }

    pub(in crate::server::state::project_contexts) fn repeats_notified_failure(
        &self,
        error: &str,
        identity: Option<&ConfigLoadFailureIdentity>,
    ) -> bool {
        let same_failure = match (&self.notified_identity, identity) {
            (Some(previous), Some(current)) => previous == current,
            _ => self.notified_error.as_deref() == Some(error),
        };
        same_failure && self.inputs.observations.changed_paths().is_empty()
    }

    pub(in crate::server::state::project_contexts) fn mark_failure_notified(
        &mut self,
        error: &str,
        identity: Option<&ConfigLoadFailureIdentity>,
    ) {
        self.notified_error = Some(error.into());
        self.notified_identity = identity.cloned();
    }

    pub(in crate::server::state::project_contexts) fn paths(&self) -> Vec<PathBuf> {
        self.inputs.observations.paths()
    }

    pub(in crate::server::state::project_contexts) fn vite_paths(&self) -> Vec<PathBuf> {
        self.inputs.vite_paths.clone()
    }
}
