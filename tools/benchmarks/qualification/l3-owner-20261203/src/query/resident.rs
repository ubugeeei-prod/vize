//! Whole public resident requests with the actual final immutable read retained.
use super::{
    adapter,
    fixtures::{Family, Sequence, Sources},
    observer::Work,
    wire,
};
use crate::harness::{Output, Request};
use serde_json::{Value, json};
use std::cell::RefCell;
use vize_incremental::template::{TemplateDocument, TemplateRead, TemplateReport};
use vize_l0::pass::NoObserver;

pub enum Reports {
    One(TemplateReport),
    Many(Vec<TemplateReport>),
}
impl Reports {
    pub fn slice(&self) -> &[TemplateReport] {
        match self {
            Self::One(value) => std::slice::from_ref(value),
            Self::Many(values) => values,
        }
    }
}
pub fn responses(reports: &Reports, sources: &Sources, sequence: Sequence) -> Value {
    assert_eq!(reports.slice().len(), sequence.len);
    Value::Array(reports.slice().iter().zip(sequence.slice()).map(|(report,index)|json!({"source":sources.snapshots[*index].as_str(),"report":wire::report(report)})).collect())
}
pub fn replay(sources: &Sources, sequence: Sequence, start: Option<usize>) -> Value {
    let mut document = TemplateDocument::default();
    if let Some(index) = start {
        drop(
            document
                .read(&sources.snapshots[index], &mut NoObserver)
                .expect("replay seed")
                .expect("seed template")
                .report()
                .expect("seed full response"),
        );
    }
    let mut steps = Vec::new();
    let mut report_rows = Vec::new();
    let mut groups = 0;
    for index in sequence.slice() {
        let mut work = Work::default();
        let read = document
            .read(&sources.snapshots[*index], &mut work)
            .expect("observed real resident read")
            .expect("real selected template");
        let report = read.report().expect("complete source response");
        groups += work.groups;
        let response =
            json!({"source":sources.snapshots[*index].as_str(),"report":wire::report(&report)});
        report_rows.push(response.clone());
        steps.push(json!({"response":response,"static_rows":adapter::rows_wire(read.relative()),"relative_complexity":wire::complexity(&read.relative().complexity),"relative_diagnostics":wire::diagnostics(read.diagnostics()),"op_visits":read.relative().op_visits,"observer":work.wire()}));
    }
    json!({"provenance":"separate genuine TemplateDocument+PassObserver replay; not the measured document","start_source":start.map(|i|sources.snapshots[i].as_str()),"responses":report_rows,"steps":steps,"groups":groups})
}
pub struct ResidentRequest {
    pub sources: Sources,
    phase: String,
    document: Option<TemplateDocument>,
    iteration: u64,
    current: Option<usize>,
    last_start: Option<usize>,
    last_sequence: Sequence,
    actual: RefCell<Option<Value>>,
}
impl ResidentRequest {
    pub fn new(family: Family, phase: &str) -> Self {
        let sources = Sources::new(family);
        let cold = matches!(phase, "fresh-document" | "lifecycle");
        let mut document = (!cold).then(TemplateDocument::default);
        if let Some(document) = &mut document {
            drop(
                document
                    .read(&sources.snapshots[0], &mut NoObserver)
                    .expect("actual warm seed")
                    .expect("seed template")
                    .report()
                    .expect("seed response"),
            );
        }
        Self {
            sources,
            phase: phase.to_owned(),
            document,
            iteration: 0,
            current: (!cold).then_some(0),
            last_start: None,
            last_sequence: Sequence::for_phase(phase, 0),
            actual: RefCell::new(None),
        }
    }
}
pub struct ResidentOutput<'a> {
    reports: Reports,
    read: TemplateRead<'a, 'a>,
    sources: &'a Sources,
    sequence: Sequence,
    actual: &'a RefCell<Option<Value>>,
}
impl Output for ResidentOutput<'_> {
    fn wire(&self) -> Value {
        let result = json!({"responses":responses(&self.reports,self.sources,self.sequence),"final_static_rows":adapter::rows_wire(self.read.relative()),"final_relative_complexity":wire::complexity(&self.read.relative().complexity),"final_relative_diagnostics":wire::diagnostics(self.read.diagnostics()),"final_op_visits":self.read.relative().op_visits,"final_authored_contributions":self.read.authored_contributions().map(|row|{let row=row.expect("every original authored contribution");json!({"op":row.op.map(|id|id.index()),"kind":row.kind.as_str(),"span":wire::span(row.span),"nesting":row.nesting,"cyclomatic":row.cyclomatic,"cognitive":row.cognitive})}).collect::<Vec<_>>()});
        *self.actual.borrow_mut() = Some(result.clone());
        result
    }
}
impl Request for ResidentRequest {
    type Output<'a> = ResidentOutput<'a>;
    fn request(&mut self) -> Self::Output<'_> {
        let cold = matches!(self.phase.as_str(), "fresh-document" | "lifecycle");
        if cold {
            self.document = Some(TemplateDocument::default());
            self.current = None;
        }
        self.last_start = self.current;
        let sequence = Sequence::for_phase(&self.phase, self.iteration);
        self.last_sequence = sequence;
        self.iteration = self
            .iteration
            .checked_add(1)
            .expect("bounded request iterations");
        let document = self.document.as_mut().expect("actual resident owner");
        let mut earlier = if sequence.len > 1 {
            Vec::with_capacity(sequence.len)
        } else {
            Vec::new()
        };
        for index in &sequence.slice()[..sequence.len - 1] {
            let read = document
                .read(&self.sources.snapshots[*index], &mut NoObserver)
                .expect("actual resident request")
                .expect("selected source");
            earlier.push(read.report().expect("complete actual response"));
        }
        let read = document
            .read(&self.sources.snapshots[sequence.last()], &mut NoObserver)
            .expect("actual resident request")
            .expect("selected source");
        let report = read.report().expect("complete actual response");
        let reports = if sequence.len == 1 {
            Reports::One(report)
        } else {
            earlier.push(report);
            Reports::Many(earlier)
        };
        self.current = Some(sequence.last());
        ResidentOutput {
            reports,
            read,
            sources: &self.sources,
            sequence,
            actual: &self.actual,
        }
    }
    fn reset_after_preflight(&mut self) {
        self.iteration = 0;
        if matches!(self.phase.as_str(), "fresh-document" | "lifecycle") {
            self.document = None;
            self.current = None;
        } else {
            let mut document = TemplateDocument::default();
            drop(
                document
                    .read(&self.sources.snapshots[0], &mut NoObserver)
                    .expect("actual reset seed")
                    .expect("selected reset seed")
                    .report()
                    .expect("complete reset response"),
            );
            self.document = Some(document);
            self.current = Some(0);
        }
    }
    fn release_returned_resources(&mut self) {
        if matches!(self.phase.as_str(), "fresh-document" | "lifecycle") {
            self.document = None;
            self.current = None;
        }
    }
    fn work_witness(&self) -> Value {
        let replay = replay(&self.sources, self.last_sequence, self.last_start);
        let actual = self.actual.borrow();
        let actual = actual.as_ref().expect("Output::wire precedes witness");
        assert_eq!(
            actual.get("responses"),
            replay.get("responses"),
            "observer replay differs from every actual lifecycle response"
        );
        let final_step = replay
            .get("steps")
            .and_then(Value::as_array)
            .and_then(|steps| steps.last())
            .expect("nonempty real replay");
        assert_eq!(
            actual.get("final_static_rows"),
            final_step.get("static_rows")
        );
        let expected = match self.phase.as_str() {
            "fresh-document" | "body-edit" | "damage-and-repair" => 1,
            "same-Arc" | "equal-new-Arc" | "prefix-only" => 0,
            "lifecycle" => 4,
            _ => panic!("unlisted phase"),
        };
        assert_eq!(replay.get("groups").and_then(Value::as_u64), Some(expected));
        json!({"stable":{"actual_response_sequence_matches_replay":true,"actual_final_static_rows_match_replay":true,"resident_replay":replay,"source_preparation_only":true},"identity_receipt":{"kind":"none"}})
    }
}
