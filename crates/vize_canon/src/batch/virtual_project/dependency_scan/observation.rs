//! Temporary numeric-only aggregate dependency-walk observation.

use std::time::{Duration, Instant};

pub(super) enum Work {
    Resolution,
    Canonical,
    Package,
    Registration,
}

pub(super) struct Observation {
    started: Option<Instant>,
    calls: [usize; 4],
    durations: [Duration; 4],
}

impl Observation {
    pub(super) fn new() -> Self {
        Self {
            started: crate::corsa_bridge::preparation_trace::enabled().then(Instant::now),
            calls: [0; 4],
            durations: [Duration::ZERO; 4],
        }
    }
    pub(super) fn start(&self) -> Option<Instant> {
        self.started.map(|_| Instant::now())
    }
    pub(super) fn record(&mut self, work: Work, started: Option<Instant>) {
        if let Some(started) = started {
            let index = work as usize;
            self.calls[index] += 1;
            self.durations[index] += started.elapsed();
        }
    }
}

impl Drop for Observation {
    fn drop(&mut self) {
        if let Some(started) = self.started {
            tracing::info!(target: "vize_editor_dependency_walk", event = "aggregate",
                elapsed_ms = started.elapsed().as_secs_f64() * 1000.0,
                resolution_calls = self.calls[0], resolution_ms = self.durations[0].as_secs_f64() * 1000.0,
                canonical_calls = self.calls[1], canonical_ms = self.durations[1].as_secs_f64() * 1000.0,
                package_calls = self.calls[2], package_ms = self.durations[2].as_secs_f64() * 1000.0,
                registration_calls = self.calls[3], registration_ms = self.durations[3].as_secs_f64() * 1000.0);
        }
    }
}
