//! Observe the actual default requirement ABI and per-ranked-entry epochs.
use super::{
    cases::Case,
    sink::{Event, Sink, Summary},
    traffic,
};
use serde_json::{Value, json};
use std::hint::black_box;
use vize_patina::markup::{MarkupRule, MarkupRules, MarkupTraversal, RankedMarkupRule};

const NAME: &str = "observer/ordinary-metadata";
struct Probe<'s> {
    id: usize,
    case: Case,
    sink: &'s Sink,
}
impl Probe<'_> {
    fn record(&self, kind: u32, value: bool) {
        self.sink.emit(
            kind,
            u32::try_from(self.id).expect("bounded instance"),
            u32::from(value),
            "",
        );
    }
}
impl MarkupRule for Probe<'_> {
    fn name(&self) -> &'static str {
        self.record(101, false);
        NAME
    }
    fn traversal(&self) -> MarkupTraversal {
        self.record(102, self.case.document);
        if self.case.document {
            MarkupTraversal::Document
        } else {
            MarkupTraversal::Full
        }
    }
    fn requires_original_element_syntax(&self) -> bool {
        self.record(103, self.case.flags);
        self.case.flags
    }
    fn retains_original_jsx_template_phase(&self) -> bool {
        self.record(104, self.case.flags);
        self.case.flags
    }
    fn requires_original_listener_syntax(&self) -> bool {
        self.record(105, self.case.flags);
        self.case.flags
    }
    // Actual default markup_requirements is the measured implementation.
}
fn pool<'s>(case: Case, sink: &'s Sink) -> Vec<Probe<'s>> {
    (0..if case.duplicates { 2 } else { case.rows })
        .map(|id| Probe { id, case, sink })
        .collect()
}
fn one<'r>(
    case: Case,
    pool: &'r [Probe<'_>],
    sink: &Sink,
    ranked: &mut Vec<RankedMarkupRule<'r>>,
    recording: bool,
) -> Summary {
    sink.reset(recording);
    ranked.clear();
    for index in 0..case.rows {
        let id = if case.duplicates {
            (case.rows - index - 1) % 2
        } else {
            index
        };
        ranked.push(RankedMarkupRule::new(index % 5, black_box(&pool[id])));
    }
    black_box(&*ranked);
    sink.summary.get()
}
fn independent(case: Case) -> Value {
    let mut rows = Vec::new();
    for id in case.ids() {
        for (kind, value) in [(101, false), (102, case.document), (103, case.flags)] {
            rows.push(Event {
                kind,
                start: u32::try_from(id).expect("bounded instance"),
                end: u32::from(value),
                text: String::new(),
            });
        }
        if case.document {
            rows.push(Event {
                kind: 104,
                start: u32::try_from(id).expect("bounded instance"),
                end: u32::from(case.flags),
                text: String::new(),
            });
        }
        rows.push(Event {
            kind: 105,
            start: u32::try_from(id).expect("bounded instance"),
            end: u32::from(case.flags),
            text: String::new(),
        });
    }
    json!({"events":rows,"entries":(0..case.rows).map(|index| json!({"rank":index % 5,"name":NAME})).collect::<Vec<_>>(),"original_element":case.flags,"original_listener":case.flags})
}
fn packet(ranked: &[RankedMarkupRule<'_>], sink: &Sink) -> Value {
    let batch = MarkupRules::new(ranked);
    json!({"events":sink.events.borrow().as_slice(),"entries":ranked.iter().map(|entry| json!({"rank":entry.rank(),"name":entry.name()})).collect::<Vec<_>>(),"original_element":batch.requires_original_element_syntax(),"original_listener":batch.requires_original_listener_syntax()})
}
pub fn capture(case: Case) -> (Value, Value, Summary, Value, Value) {
    let sink = Sink::default();
    let pool = pool(case, &sink);
    // Backing output storage is prepared outside metadata construction windows.
    // The window observes Ranked::new and its returned packet, not Vec growth.
    let mut ranked = Vec::with_capacity(case.rows);
    let cold_summary = one(case, &pool, &sink, &mut ranked, true);
    let cold = packet(&ranked, &sink);
    let repeat_summary = one(case, &pool, &sink, &mut ranked, true);
    let repeat = packet(&ranked, &sink);
    let reference = independent(case);
    (
        cold,
        repeat,
        cold_summary,
        json!({"entries":case.rows,"events":cold_summary.count,"instances":pool.len(),"repeat_summary":repeat_summary}),
        reference,
    )
}
pub fn count(case: Case) -> Value {
    let sink = Sink::default();
    let pool = pool(case, &sink);
    let mut ranked = Vec::with_capacity(case.rows);
    assert_eq!(sink.summary.get(), Summary::default());
    // No Ranked::new or metadata packet has been called in preparation.
    let (cold, cold_metrics) = traffic::window(|| one(case, &pool, &sink, &mut ranked, false));
    black_box(&ranked);
    let (warm, warm_metrics) = traffic::window(|| {
        let mut total = Summary::default();
        for _ in 0..15 {
            total.add(one(case, &pool, &sink, &mut ranked, false));
        }
        total
    });
    assert!(sink.events.borrow().is_empty());
    json!({"cold":{"summary":cold,"metrics":cold_metrics},"warm":{"calls":15,"summary":warm,"metrics":warm_metrics}})
}
