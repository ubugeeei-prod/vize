//! Source-identical old/new resident requests; all wire construction stays untimed.
#![expect(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing,
    clippy::disallowed_types,
    reason = "fixed benchmark scenes use the public Arc<String> owner and complete owned replies"
)]

use davinci_harness::{
    alloc::{self, CountingAllocator},
    instruction,
};
use std::{alloc::System, hint::black_box, sync::Arc, time::Instant};
use vize_incremental::template::{TemplateDocument, TemplateReport};
use vize_l0::pass::{NoObserver, PassEvent, PassObserver};

#[global_allocator]
static ALLOCATOR: CountingAllocator<System> = CountingAllocator::system();
const SCHEMA: &str = "vize.resident-static-ab.v1";
const REPETITIONS: u32 = 256;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    Validate,
    Time,
    Observe,
    Instruction,
}
impl Mode {
    fn name(self) -> &'static str {
        match self {
            Self::Validate => "validate",
            Self::Time => "time",
            Self::Observe => "observe",
            Self::Instruction => "instruction",
        }
    }
}
#[derive(Clone, Copy, PartialEq, Eq)]
enum Scene {
    Fresh,
    Same,
    Equal,
    Prefix,
    Body,
    Damaged,
    Lifecycle,
}
const SCENES: [Scene; 7] = [
    Scene::Fresh,
    Scene::Same,
    Scene::Equal,
    Scene::Prefix,
    Scene::Body,
    Scene::Damaged,
    Scene::Lifecycle,
];
impl Scene {
    fn name(self) -> &'static str {
        match self {
            Self::Fresh => "fresh-document",
            Self::Same => "same-arc",
            Self::Equal => "equal-arc-roundtrip",
            Self::Prefix => "prefix-roundtrip",
            Self::Body => "body-roundtrip",
            Self::Damaged => "damaged-roundtrip",
            Self::Lifecycle => "lifecycle",
        }
    }
    fn frames(self) -> &'static [usize] {
        match self {
            Self::Fresh | Self::Same => &[0],
            Self::Equal => &[1, 0],
            Self::Prefix => &[2, 0],
            Self::Body => &[3, 0],
            Self::Damaged => &[4, 0],
            Self::Lifecycle => &[0, 2, 3, 4, 0],
        }
    }
    fn groups(self) -> u32 {
        match self {
            Self::Fresh => 1,
            Self::Same | Self::Equal | Self::Prefix => 0,
            Self::Body | Self::Damaged => 2,
            Self::Lifecycle => 3,
        }
    }
}
struct Fixture {
    name: &'static str,
    frames: [Arc<String>; 5],
}
impl Fixture {
    fn new(name: &'static str, width: usize) -> Self {
        let body = "<p v-if='a && b' class='x'>雪</p>".repeat(width);
        let base = format!("<script src='outside.ts'></script><template>{body}</template>");
        let equal = base.clone();
        let prefix = format!("<!--🧭-->\r\n{base}");
        let edited = base.replace("a && b", "ready || done");
        let damaged = base.replace("v-if='a && b' class='x'", ":x=");
        let frames = [base, equal, prefix, edited, damaged].map(Arc::new);
        assert!(!Arc::ptr_eq(&frames[0], &frames[1]));
        assert_eq!(frames[0], frames[1]);
        assert_ne!(frames[0], frames[3]);
        assert_ne!(frames[0], frames[4]);
        Self { name, frames }
    }
}
fn report(document: &mut TemplateDocument, source: &Arc<String>) -> TemplateReport {
    document
        .read(black_box(source), &mut NoObserver)
        .expect("real resident read")
        .expect("selected original template")
        .report()
        .expect("complete editor reply")
}
fn sequence(document: &mut TemplateDocument, fixture: &Fixture, scene: Scene) -> TemplateReport {
    let (last, earlier) = scene.frames().split_last().unwrap();
    for index in earlier {
        drop(black_box(report(document, &fixture.frames[*index])));
    }
    report(document, &fixture.frames[*last])
}
struct Scenario<'a> {
    fixture: &'a Fixture,
    scene: Scene,
    document: TemplateDocument,
}
impl<'a> Scenario<'a> {
    fn new(fixture: &'a Fixture, scene: Scene) -> Self {
        let mut value = Self {
            fixture,
            scene,
            document: TemplateDocument::default(),
        };
        value.reset();
        value
    }
    fn reset(&mut self) {
        self.document = TemplateDocument::default();
        if self.scene != Scene::Fresh {
            drop(report(&mut self.document, &self.fixture.frames[0]));
        }
    }
    fn request(&mut self) -> TemplateReport {
        if self.scene == Scene::Fresh {
            // This local owner's destruction precedes return in every mode.
            let mut document = TemplateDocument::default();
            sequence(&mut document, self.fixture, self.scene)
        } else {
            sequence(&mut self.document, self.fixture, self.scene)
        }
    }
}
#[derive(Default)]
struct Work {
    groups: u32,
    group_exits: u32,
    passes: u32,
    pass_exits: u32,
    events: Vec<String>,
}
impl PassObserver for Work {
    fn before_pass(&mut self, event: &PassEvent<'_>) {
        self.groups += u32::from(event.is_group_entry());
        self.passes += 1;
        self.events.push(format!("before:{event:?}"));
    }
    fn after_pass(&mut self, event: &PassEvent<'_>) {
        self.group_exits += u32::from(event.is_group_exit());
        self.pass_exits += 1;
        self.events.push(format!("after:{event:?}"));
    }
}
struct Witness {
    fingerprint: String,
    final_report: TemplateReport,
    work: Work,
    calls: usize,
}
fn witness(fixture: &Fixture, scene: Scene) -> Witness {
    let mut document = TemplateDocument::default();
    if scene != Scene::Fresh {
        drop(report(&mut document, &fixture.frames[0]));
    }
    let mut work = Work::default();
    let mut products = Vec::new();
    let mut last = None;
    for index in scene.frames() {
        let source = &fixture.frames[*index];
        let read = document
            .read(source, &mut work)
            .expect("genuine observed replay")
            .expect("original template in every requested frame");
        let reply = read.report().expect("full observed reply");
        assert_eq!(reply.diagnostics.is_empty(), *index != 4);
        assert!(read.relative().op_visits > 0);
        let block = read.block();
        assert!(core::ptr::eq(block.root_source(), source.as_str()));
        // Format only data fields, never pointers, allocators or read objects.
        products.push(format!(
            "{:?}",
            (
                &reply,
                read.relative().static_facts.sorted_entries(),
                read.relative().op_visits,
                block.span(),
                block.source(),
                block.root_source(),
                read.opening()
            )
        ));
        last = Some(reply);
    }
    assert_eq!(work.groups, scene.groups());
    assert_eq!(work.group_exits, work.groups);
    assert_eq!(work.passes, 2 * work.groups);
    assert_eq!(work.pass_exits, work.passes);
    let fingerprint = hex(format!("{:?}", (products, &work.events)).as_bytes());
    Witness {
        fingerprint,
        final_report: last.unwrap(),
        work,
        calls: scene.frames().len(),
    }
}
fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut value = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        value.push(char::from(DIGITS[usize::from(byte >> 4)]));
        value.push(char::from(DIGITS[usize::from(byte & 15)]));
    }
    value
}
#[derive(Default)]
struct Metrics {
    elapsed: Option<u64>,
    calls: Option<u64>,
    peak: Option<u64>,
    live: Option<i64>,
}
fn nullable(value: Option<impl std::fmt::Display>) -> String {
    value.map_or_else(|| "null".to_owned(), |value| value.to_string())
}
fn cell(fixture: &Fixture, scene: Scene, mode: Mode) {
    let id = format!("{}/{}", fixture.name, scene.name());
    let instruction_id = format!(
        "resident_static_{}_{}",
        fixture.name,
        scene.name().replace('-', "_")
    );
    let mut scenario = Scenario::new(fixture, scene);
    // One fixed request preflight warms ordinary process-global/pool machinery.
    let preflight = scenario.request();
    let preflight_reply = format!("{preflight:?}");
    drop(preflight);
    scenario.reset();
    let mut metrics = Metrics::default();
    let returned = match mode {
        Mode::Validate => scenario.request(),
        Mode::Time => {
            let start = Instant::now();
            for _ in 0..REPETITIONS {
                drop(black_box(scenario.request()));
            }
            metrics.elapsed =
                Some(u64::try_from(start.elapsed().as_nanos()).expect("bounded elapsed ns"));
            // A separate genuine untimed return validates the destroyed batch.
            scenario.request()
        }
        Mode::Observe => {
            let before = alloc::stats();
            let (reply, measured) = alloc::measure_returning(|| scenario.request());
            let after = alloc::stats();
            let measured = measured.expect("real CountingAllocator<System>");
            metrics.calls = Some(measured.calls);
            metrics.peak = Some(measured.peak_bytes_over_start);
            metrics.live = Some(
                i64::try_from(i128::from(after.live_bytes) - i128::from(before.live_bytes))
                    .expect("signed live-byte delta"),
            );
            reply
        }
        Mode::Instruction => {
            let reply = instruction::measure(&instruction_id, || scenario.request());
            instruction::record(&instruction_id, &id, "whole-request-return");
            reply
        }
    };
    // Report assertions, full reply formatting and replay all follow the window.
    assert_eq!(format!("{returned:?}"), preflight_reply);
    drop(returned);
    let observed = witness(fixture, scene);
    assert_eq!(format!("{:?}", observed.final_report), preflight_reply);
    let repetitions = if mode == Mode::Time { REPETITIONS } else { 1 };
    let window = match mode {
        Mode::Validate => "none",
        Mode::Time => "whole-request-with-returned-report-drop",
        _ => "whole-request-return",
    };
    let instruction = if mode == Mode::Instruction {
        format!("\"{instruction_id}\"")
    } else {
        "null".to_owned()
    };
    let wire_source = if mode == Mode::Time {
        "post-batch-return-and-observer-replay"
    } else {
        "returned-report-and-observer-replay"
    };
    println!(
        "{{\"schema\":\"{SCHEMA}\",\"type\":\"cell\",\"id\":\"{id}\",\"mode\":\"{}\",\"window\":\"{window}\",\"repetitions\":{repetitions},\"public_read_calls_per_request\":{},\"elapsed_ns\":{},\"alloc_calls\":{},\"peak_bytes_over_start\":{},\"live_bytes_over_start\":{},\"instruction_id\":{instruction},\"fingerprint_hex\":\"{}\",\"work\":{{\"provenance\":\"separate-untimed-public-PassObserver-replay\",\"actual_replay_read_calls\":{},\"group_entries\":{},\"group_exits\":{},\"pass_entries\":{},\"pass_exits\":{}}},\"wire_source\":\"{wire_source}\"}}",
        mode.name(),
        scene.frames().len(),
        nullable(metrics.elapsed),
        nullable(metrics.calls),
        nullable(metrics.peak),
        nullable(metrics.live),
        observed.fingerprint,
        observed.calls,
        observed.work.groups,
        observed.work.group_exits,
        observed.work.passes,
        observed.work.pass_exits
    );
}
fn main() -> Result<(), String> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let [mode] = args.as_slice() else {
        return Err("usage: resident_static_ab <validate|time|observe|instruction>".to_owned());
    };
    let mode = match mode.as_str() {
        "validate" => Mode::Validate,
        "time" => Mode::Time,
        "observe" => Mode::Observe,
        "instruction" => Mode::Instruction,
        _ => return Err("unlisted mode".to_owned()),
    };
    if instruction::requested() != (mode == Mode::Instruction) {
        return Err("instruction environment must match the exact mode".to_owned());
    }
    if mode != Mode::Validate {
        alloc::mark_installed();
    }
    if mode == Mode::Instruction {
        instruction::initialize();
    }
    println!(
        "{{\"schema\":\"{SCHEMA}\",\"type\":\"process\",\"mode\":\"{}\",\"allocator\":\"CountingAllocator<System>\",\"cells\":14,\"time_repetitions\":{REPETITIONS},\"measurement_windows\":{}}}",
        mode.name(),
        if mode == Mode::Validate { 0 } else { 14 }
    );
    for fixture in [Fixture::new("small", 1), Fixture::new("width64", 64)] {
        for scene in SCENES {
            cell(&fixture, scene, mode);
        }
    }
    Ok(())
}
