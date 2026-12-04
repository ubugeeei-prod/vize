//! Source-identical old/new resident requests; all wire construction stays untimed.
#![expect(
    clippy::unwrap_used,
    clippy::expect_used,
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
use vize_l0::pass::NoObserver;

mod witness;
use witness::{formatted, witness};

#[global_allocator]
static ALLOCATOR: CountingAllocator<System> = CountingAllocator::system();
const SCHEMA: &str = "vize.resident-static-ab.v2";
const REPETITIONS: u32 = 4096;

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
        let base = formatted(format_args!(
            "<script src='outside.ts'></script><template>{body}</template>"
        ));
        let equal = base.clone();
        let prefix = formatted(format_args!("<!--🧭-->\r\n{base}"));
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
struct Metrics {
    elapsed: Option<u64>,
    calls: Option<u64>,
    peak: Option<u64>,
    live: Option<i64>,
}
fn nullable(value: Option<impl std::fmt::Display>) -> String {
    value.map_or_else(
        || "null".to_owned(),
        |value| formatted(format_args!("{value}")),
    )
}
fn cell(fixture: &Fixture, scene: Scene, mode: Mode) {
    let id = formatted(format_args!("{}/{}", fixture.name, scene.name()));
    let instruction_id = formatted(format_args!(
        "resident_static_{}_{}",
        fixture.name,
        scene.name().replace('-', "_")
    ));
    let mut scenario = Scenario::new(fixture, scene);
    // One fixed request preflight warms ordinary process-global/pool machinery.
    let preflight = scenario.request();
    let preflight_reply = formatted(format_args!("{preflight:?}"));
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
    assert_eq!(formatted(format_args!("{returned:?}")), preflight_reply);
    drop(returned);
    let observed = witness(fixture, scene);
    assert_eq!(
        formatted(format_args!("{:?}", observed.final_report)),
        preflight_reply
    );
    let repetitions = if mode == Mode::Time { REPETITIONS } else { 1 };
    let window = match mode {
        Mode::Validate => "none",
        Mode::Time => "whole-request-with-returned-report-drop",
        _ => "whole-request-return",
    };
    let instruction = if mode == Mode::Instruction {
        formatted(format_args!("\"{instruction_id}\""))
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
