//! Real host snapshots. Public host API deliberately exposes no inner pass observer.
use super::{
    fixtures::{Family, Sequence, Sources},
    resident::{Reports, replay, responses},
    wire,
};
use crate::harness::{Output, Request};
use serde_json::{Value, json};
use std::{cell::RefCell, sync::Arc};
use tower_lsp::lsp_types::{TextDocumentContentChangeEvent, Url};
use vize_maestro::{
    server::ServerState,
    source_project::{SnapshotRefusal, SourceSnapshot, SourceSnapshotCache, TemplateRequestError},
};

struct Actual {
    semantic: Value,
    records: Value,
    prior_present: bool,
}
enum Snapshots {
    One(Arc<SourceSnapshot>),
    Many(Vec<Arc<SourceSnapshot>>),
}
impl Snapshots {
    fn slice(&self) -> &[Arc<SourceSnapshot>] {
        match self {
            Self::One(value) => std::slice::from_ref(value),
            Self::Many(values) => values,
        }
    }
}
// Embed the same owning source selected by this external package's checked alias.
// These bytes are source receipts, never a substitute for runtime pass counters.
const HOST_ENTRY_SOURCE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../source/crates/vize_maestro/src/source_project/template.rs"
));
const HOST_STORAGE_SOURCE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../source/crates/vize_maestro/src/document/store.rs"
));
fn exclusive_path_source_witness() -> Value {
    assert_eq!(HOST_ENTRY_SOURCE.matches(".template_passes").count(), 1);
    assert_eq!(
        HOST_ENTRY_SOURCE
            .matches(".get_or_init(Default::default)")
            .count(),
        1
    );
    assert_eq!(
        HOST_ENTRY_SOURCE
            .matches(".read(self.source_owner(), &mut vize_l0::pass::NoObserver)")
            .count(),
        1
    );
    assert!(HOST_STORAGE_SOURCE.contains(
        "OnceLock<Arc<parking_lot::Mutex<vize_incremental::template::TemplateDocument>>>"
    ));
    json!({"kind":"exclusive public owning call path; source receipt, not a runtime pass count",
        "entry_path":"crates/vize_maestro/src/source_project/template.rs",
        "entry_sha256":crate::harness::sha256_bytes(HOST_ENTRY_SOURCE.as_bytes()),
        "storage_path":"crates/vize_maestro/src/document/store.rs",
        "storage_sha256":crate::harness::sha256_bytes(HOST_STORAGE_SOURCE.as_bytes()),
        "concrete_storage":"OnceLock<Arc<Mutex<vize_incremental::template::TemplateDocument>>>",
        "public_request":"SourceSnapshot::template_report -> actual document.template_passes -> TemplateDocument::read -> TemplateRead::report",
        "source_owner":"actual captured snapshot Arc via private source_owner()",
        "observer_policy":"NoObserver; no external pass-count attachment",
        "runtime_public_witness":"actual nonempty full reports, current-source guards, cache Arc relationships and Superseded rejection"})
}
fn current(snapshot: &SourceSnapshot, state: &ServerState) -> &'static str {
    match snapshot.check_current(&state.documents) {
        Ok(()) => "ok",
        Err(SnapshotRefusal::Superseded) => "Superseded",
        Err(_) => panic!("unlisted current host snapshot refusal"),
    }
}
fn mutate(state: &ServerState, uri: &Url, source: &str, version: &mut i32) {
    *version = version
        .checked_add(1)
        .expect("bounded monotonic editor version");
    assert!(
        state.documents.apply_changes(
            uri,
            vec![TextDocumentContentChangeEvent {
                range: None,
                range_length: None,
                text: source.to_owned()
            }],
            *version
        ),
        "real host rejected monotonic edit"
    );
}
fn capture(
    state: &ServerState,
    cache: &SourceSnapshotCache,
    uri: &Url,
) -> (
    Arc<SourceSnapshot>,
    vize_incremental::template::TemplateReport,
) {
    let snapshot = cache
        .capture(&state.documents, uri)
        .expect("real current snapshot");
    let report = snapshot
        .template_report(state)
        .expect("real host template request")
        .expect("host selected original template");
    (snapshot, report)
}
pub struct HostRequest {
    family: Family,
    pub sources: Sources,
    phase: String,
    state: Option<ServerState>,
    cache: Option<SourceSnapshotCache>,
    uri: Url,
    version: i32,
    iteration: u64,
    current: Option<usize>,
    last_snapshot: Option<Arc<SourceSnapshot>>,
    last_start: Option<usize>,
    last_sequence: Sequence,
    actual: RefCell<Option<Actual>>,
}
impl HostRequest {
    pub fn new(family: Family, phase: &str) -> Self {
        let sources = Sources::new(family);
        let uri = Url::parse("file:///component.vue").expect("fixed actual URI");
        let mut value = Self {
            family,
            sources,
            phase: phase.to_owned(),
            state: None,
            cache: None,
            uri,
            version: 1,
            iteration: 0,
            current: None,
            last_snapshot: None,
            last_start: None,
            last_sequence: Sequence::for_phase(phase, 0),
            actual: RefCell::new(None),
        };
        if !matches!(phase, "fresh-document" | "lifecycle") {
            value.reset();
            let (snapshot, _) = capture(
                value.state.as_ref().expect("state"),
                value.cache.as_ref().expect("cache"),
                &value.uri,
            );
            value.last_snapshot = Some(snapshot);
        }
        value
    }
    fn reset(&mut self) {
        self.last_snapshot = None;
        self.state = Some(ServerState::new());
        self.cache = Some(SourceSnapshotCache::default());
        self.version = 1;
        self.current = Some(0);
        self.state
            .as_ref()
            .expect("new actual state")
            .documents
            .open(
                self.uri.clone(),
                self.sources.snapshots[0].as_str().to_owned(),
                1,
                "vue".to_owned(),
            );
    }
}
pub struct HostOutput<'a> {
    reports: Reports,
    snapshots: Snapshots,
    prior: Option<Arc<SourceSnapshot>>,
    state: &'a ServerState,
    sources: &'a Sources,
    sequence: Sequence,
    actual: &'a RefCell<Option<Actual>>,
}
impl Output for HostOutput<'_> {
    fn wire(&self) -> Value {
        let mut all = Vec::new();
        if let Some(prior) = &self.prior {
            all.push(prior);
        }
        all.extend(self.snapshots.slice().iter());
        let first_version = all.first().expect("actual snapshots").version();
        let mut unique_revisions: Vec<u64> = Vec::new();
        let mut records = Vec::new();
        let mut normalized = Vec::new();
        for (ordinal, snapshot) in all.iter().enumerate() {
            let revision = snapshot.revision();
            let rank = match unique_revisions.iter().position(|seen| *seen == revision) {
                Some(rank) => rank,
                None => {
                    if let Some(previous) = unique_revisions.last() {
                        assert!(
                            revision > *previous,
                            "new actual host revision must increase"
                        );
                    }
                    unique_revisions.push(revision);
                    unique_revisions.len() - 1
                }
            };
            let same_arc = ordinal > 0 && Arc::ptr_eq(all[ordinal - 1], snapshot);
            let result = current(snapshot, self.state);
            let delta = snapshot
                .version()
                .checked_sub(first_version)
                .expect("bounded real editor version delta");
            let normalized_row = json!({"ordinal":ordinal,"source":snapshot.source(),"uri":snapshot.uri().as_str(),"language_id":snapshot.language_id(),"same_arc_as_previous":same_arc,"current_result":result,"revision_ordinal":rank,"version_delta":delta});
            let mut raw = normalized_row.clone();
            let object = raw.as_object_mut().expect("typed identity object");
            object.insert("revision".to_owned(), json!(revision.to_string()));
            object.insert("version".to_owned(), json!(snapshot.version()));
            records.push(raw);
            normalized.push(normalized_row);
        }
        for (snapshot, index) in self.snapshots.slice().iter().zip(self.sequence.slice()) {
            assert_eq!(
                snapshot.source(),
                self.sources.snapshots[*index].as_str(),
                "actual host owner differs from requested revision"
            );
        }
        let result = json!({"responses":responses(&self.reports,self.sources,self.sequence),"snapshot_identity":{"normalization":"first-seen real revision ranks; actual editor versions relative to first retained record; raw values retained in typed work receipt","record_sequence":"prior-if-warm,then-responses","prior_snapshot_present":self.prior.is_some(),"records":normalized}});
        *self.actual.borrow_mut() = Some(Actual {
            semantic: result.clone(),
            records: Value::Array(records),
            prior_present: self.prior.is_some(),
        });
        result
    }
}
impl Request for HostRequest {
    type Output<'a> = HostOutput<'a>;
    fn request(&mut self) -> Self::Output<'_> {
        let cold = matches!(self.phase.as_str(), "fresh-document" | "lifecycle");
        if cold {
            self.reset();
            self.current = None;
        }
        self.last_start = if cold { None } else { self.current };
        let sequence = Sequence::for_phase(&self.phase, self.iteration);
        self.last_sequence = sequence;
        self.iteration = self
            .iteration
            .checked_add(1)
            .expect("bounded request count");
        let prior = self.last_snapshot.clone();
        let state = self.state.as_ref().expect("actual host state");
        let cache = self.cache.as_ref().expect("actual cache");
        let mut reports = if sequence.len > 1 {
            Vec::with_capacity(sequence.len)
        } else {
            Vec::new()
        };
        let mut snapshots = if sequence.len > 1 {
            Vec::with_capacity(sequence.len)
        } else {
            Vec::new()
        };
        let mut one = None;
        for index in sequence.slice() {
            if self.current.is_some_and(|current| current != *index) {
                mutate(
                    state,
                    &self.uri,
                    &self.sources.snapshots[*index],
                    &mut self.version,
                );
            }
            let (snapshot, report) = capture(state, cache, &self.uri);
            self.current = Some(*index);
            self.last_snapshot = Some(Arc::clone(&snapshot));
            if sequence.len == 1 {
                one = Some((snapshot, report));
            } else {
                snapshots.push(snapshot);
                reports.push(report);
            }
        }
        let (snapshots, reports) = if let Some((snapshot, report)) = one {
            (Snapshots::One(snapshot), Reports::One(report))
        } else {
            (Snapshots::Many(snapshots), Reports::Many(reports))
        };
        HostOutput {
            reports,
            snapshots,
            prior,
            state,
            sources: &self.sources,
            sequence,
            actual: &self.actual,
        }
    }
    fn reset_after_preflight(&mut self) {
        self.iteration = 0;
        if matches!(self.phase.as_str(), "fresh-document" | "lifecycle") {
            self.last_snapshot = None;
            self.cache = None;
            self.state = None;
            self.current = None;
        } else {
            self.reset();
            let (snapshot, _) = capture(
                self.state.as_ref().expect("actual reset state"),
                self.cache.as_ref().expect("actual reset cache"),
                &self.uri,
            );
            self.last_snapshot = Some(snapshot);
        }
    }
    fn release_returned_resources(&mut self) {
        if matches!(self.phase.as_str(), "fresh-document" | "lifecycle") {
            self.last_snapshot = None;
            self.cache = None;
            self.state = None;
            self.current = None;
        }
    }
    fn work_witness(&self) -> Value {
        let actual = self.actual.borrow();
        let actual = actual
            .as_ref()
            .expect("actual Output::wire precedes work witness");
        let resident = replay(&self.sources, self.last_sequence, self.last_start);
        assert_eq!(
            actual.semantic.get("responses"),
            resident.get("responses"),
            "independent resident replay differs from every actual host report"
        );
        let state = ServerState::new();
        let cache = SourceSnapshotCache::default();
        let uri = Url::parse("file:///component.vue").expect("fixed URI");
        state.documents.open(
            uri.clone(),
            self.sources.snapshots[0].as_str().to_owned(),
            1,
            "vue".to_owned(),
        );
        let (old, _) = capture(&state, &cache, &uri);
        let mut version = 1;
        mutate(&state, &uri, &self.sources.snapshots[3], &mut version);
        let (new, _) = capture(&state, &cache, &uri);
        assert!(!Arc::ptr_eq(&old, &new));
        assert_eq!(
            old.check_current(&state.documents),
            Err(SnapshotRefusal::Superseded)
        );
        assert!(
            matches!(
                old.template_report(&state),
                Err(TemplateRequestError::Host(SnapshotRefusal::Superseded))
            ),
            "actual old host report must refuse publication"
        );
        assert!(new.check_current(&state.documents).is_ok());
        json!({"stable":{"provenance":"actual returned host snapshots plus separately labeled independent TemplateDocument observer replay","family":self.family.name(),"identity_record_sequence":"prior-if-warm,then-responses","prior_snapshot_present":actual.prior_present,"identity_contract":actual.semantic["snapshot_identity"]["records"],"internal_pass_counts":{"kind":"unavailable","reason":"public SourceSnapshot::template_report hardcodes NoObserver; template_passes storage is private"},"reports_match_actual":true,"exclusive_path_source_witness":exclusive_path_source_witness(),"resident_replay":resident,"stale_control":{"kind":"Superseded","observed":true},"source_preparation_only":true},"identity_receipt":{"kind":"host","records":actual.records}})
    }
}
