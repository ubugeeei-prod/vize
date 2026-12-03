//! Complete untimed reply/work witnesses for the public request benchmark.
use super::{Fixture, Scene, report};
use std::fmt::{Arguments, Write};
use vize_incremental::template::{TemplateDocument, TemplateReport};
use vize_l0::pass::{PassEvent, PassObserver};

// Keep the complete standard String representation; none of this formatting
// occurs inside the request, allocation or instruction windows.
pub(super) fn formatted(arguments: Arguments<'_>) -> String {
    let mut value = String::new();
    value
        .write_fmt(arguments)
        .expect("complete owned Debug wire");
    value
}

#[derive(Default)]
pub(super) struct Work {
    pub(super) groups: u32,
    pub(super) group_exits: u32,
    pub(super) passes: u32,
    pub(super) pass_exits: u32,
    events: Vec<String>,
}
impl PassObserver for Work {
    fn before_pass(&mut self, event: &PassEvent<'_>) {
        self.groups += u32::from(event.is_group_entry());
        self.passes += 1;
        self.events
            .push(formatted(format_args!("before:{event:?}")));
    }
    fn after_pass(&mut self, event: &PassEvent<'_>) {
        self.group_exits += u32::from(event.is_group_exit());
        self.pass_exits += 1;
        self.events.push(formatted(format_args!("after:{event:?}")));
    }
}
pub(super) struct Witness {
    pub(super) fingerprint: String,
    pub(super) final_report: TemplateReport,
    pub(super) work: Work,
    pub(super) calls: usize,
}
pub(super) fn witness(fixture: &Fixture, scene: Scene) -> Witness {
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
        products.push(formatted(format_args!(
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
        )));
        last = Some(reply);
    }
    assert_eq!(work.groups, scene.groups());
    assert_eq!(work.group_exits, work.groups);
    assert_eq!(work.passes, 2 * work.groups);
    assert_eq!(work.pass_exits, work.passes);
    let fingerprint = hex(formatted(format_args!("{:?}", (products, &work.events))).as_bytes());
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
