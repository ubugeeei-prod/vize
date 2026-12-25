//! Read the running language server's projects, including unsaved documents.
//! On 7.1, createSnapshot starts an independent graph even on an LSP pipe.
//! The editor endpoint retains one reference per successful request, including
//! when it returns the same ID twice. Never advance the independent lineage.

use corsa::{
    CorsaError,
    api::{
        ApiClient, ApiDialect, ManagedSnapshot, ProjectResponse, SnapshotChanges, SnapshotHandle,
    },
    runtime::block_on,
};
use serde_json::json;
use vize_shared_lib::cstr;

pub(super) enum SnapshotLease<'a> {
    Managed(ManagedSnapshot),
    Current(CurrentSnapshot<'a>),
}

pub(super) struct CurrentSnapshot<'a> {
    client: &'a ApiClient,
    handle: SnapshotHandle,
    projects: Vec<ProjectResponse>,
    changes: Option<SnapshotChanges>,
    released: bool,
}

impl<'a> SnapshotLease<'a> {
    pub(super) fn attached(client: &'a ApiClient) -> Result<Self, CorsaError> {
        block_on(client.initialize())?;
        if client.dialect() != Some(ApiDialect::DerivedSnapshots) {
            return block_on(client.update_snapshot(Default::default())).map(Self::Managed);
        }

        // Use the SDK transport so project handles remain scoped to this snapshot.
        let mut response = block_on(client.raw_json_request(
            "getCurrentLanguageServerSnapshot",
            json!({"changes":{"ensurePrograms":true}}),
        ))?;
        let handle = response
            .get("snapshot")
            .and_then(serde_json::Value::as_u64)
            .filter(|id| *id != 0)
            .ok_or_else(|| CorsaError::Protocol("missing language server snapshot ID".into()))?;
        let mut current = CurrentSnapshot {
            client,
            handle: SnapshotHandle::from(cstr!("{handle}").as_str()),
            projects: Vec::new(),
            changes: None,
            released: false,
        };
        // Establish ownership before decoding fallible project descriptors.
        current.projects = serde_json::from_value(
            response
                .get_mut("projects")
                .map_or(serde_json::Value::Null, serde_json::Value::take),
        )?;
        current.changes = serde_json::from_value(
            response
                .get_mut("changes")
                .map_or(serde_json::Value::Null, serde_json::Value::take),
        )?;
        Ok(Self::Current(current))
    }

    pub(super) fn handle(&self) -> &SnapshotHandle {
        match self {
            Self::Managed(s) => &s.handle,
            Self::Current(s) => &s.handle,
        }
    }

    pub(super) fn projects(&self) -> &[ProjectResponse] {
        match self {
            Self::Managed(s) => &s.projects,
            Self::Current(s) => &s.projects,
        }
    }

    pub(super) fn changes(&self) -> &Option<SnapshotChanges> {
        match self {
            Self::Managed(s) => &s.changes,
            Self::Current(s) => &s.changes,
        }
    }

    pub(super) fn release(&mut self) -> Result<(), CorsaError> {
        match self {
            Self::Managed(s) => block_on(s.release()),
            Self::Current(s) => s.release(),
        }
    }
}

impl CurrentSnapshot<'_> {
    fn release(&mut self) -> Result<(), CorsaError> {
        if std::mem::replace(&mut self.released, true) {
            return Ok(());
        }
        let result = block_on(
            self.client
                .raw_json_request("release", json!({"snapshot":self.handle})),
        )?;
        if result != true {
            return Err(CorsaError::Protocol(
                "language server snapshot release was not acknowledged".into(),
            ));
        }
        Ok(())
    }
}

impl Drop for CurrentSnapshot<'_> {
    fn drop(&mut self) {
        let _ = self.release();
    }
}
